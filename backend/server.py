from fastapi import FastAPI, APIRouter, HTTPException, Depends, File, UploadFile, status, Request
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
import base64
import copy
import hashlib
import hmac
import json
import os
import logging
from pathlib import Path
from datetime import datetime, timedelta, timezone
import uuid
import time
from typing import List, Optional
import requests
import re

from firebase_config import db, firebase_auth
from firebase_admin import firestore
from models import *
from auth_middleware import verify_token, get_current_user, require_super_admin, require_team_admin, require_event_organizer
from app.board_themes import BOARD_THEME_IDS
from app.registration_form import (
    PHOTO_TOO_LARGE_MESSAGE,
    category_price,
    detect_member_header_row,
    is_document_size_error,
    is_member_phone,
    normalize_phone_number,
    parse_member_rows,
    resolve_registration_category,
    resolve_registration_form_config,
    validate_registration_payload,
)
from app.vouchers import (
    REASON_EXPIRED,
    REASON_FULLY_USED,
    compute_amount_due,
    discount_amount,
    generate_code,
    is_valid_custom_code,
    normalize_code,
    validate_voucher,
    validate_voucher_definition,
)
from utils.bid_increments import next_bid_amount, normalize_tiers

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# Create the main app
app = FastAPI(title="Sports Auction API")

# Create a router with /api prefix
api_router = APIRouter(prefix="/api")

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# Dual backend: firestore (default/production) | postgres (local Docker / staging)
try:
    from app.core.config import get_settings as _get_settings
    from app.data import pg_repo as _pg
    _USE_POSTGRES = _get_settings().use_postgres
except Exception as _cfg_err:
    logger.warning(f"Postgres config unavailable, using Firestore only: {_cfg_err}")
    _USE_POSTGRES = False
    _pg = None

# Schedule generator is pure (no DB, no config) — import it on its own
# so the generate endpoint works even when the Postgres config is
# unavailable (Firestore-only mode).
from app.schedule import generate_schedule as _generate_schedule
from app.schedule import prepare_edited_schedule as _prepare_edited_schedule
from app.schedule import validate_schedule as _validate_schedule
# AI interpretation of free-text conditions (Groq). The module reads
# GROQ_API_KEY from the environment itself; without a key the interpret
# endpoint fails gracefully and the manual form keeps working.
from app.schedule_ai import AINotConfiguredError as _AINotConfiguredError
from app.schedule_ai import AIGenerationError as _AIGenerationError
from app.schedule_ai import generate_schedule_ai_or_fallback as _generate_schedule_ai_or_fallback
from app.schedule_ai import interpret_conditions as _interpret_conditions
# Tournament conduction (KGRA modules): pure logic in app.tournament,
# result-photo vision parsing in app.result_photo_ai (Groq, key only
# from GROQ_API_KEY). Notifications are prepared templates only —
# status "gated", no sending code path.
from app import tournament as _tournament
# Official access: private link + PIN per official (no account).
# Only hashes are stored; see app.official_access for the rules.
from app import official_access as _official_access
from app.result_photo_ai import (
    ResultPhotoNotConfiguredError as _ResultPhotoNotConfiguredError,
)
from app.result_photo_ai import ResultPhotoParseError as _ResultPhotoParseError
from app.result_photo_ai import parse_result_photo as _parse_result_photo

logger.info(f"DATA_BACKEND={'postgres' if _USE_POSTGRES else 'firestore'}")

# Cloudinary configuration (using unsigned uploads, no API secret needed)
CLOUDINARY_CLOUD_NAME = os.getenv('CLOUDINARY_CLOUD_NAME', 'drok5rkeb')
CLOUDINARY_UPLOAD_PRESET = os.getenv('CLOUDINARY_UPLOAD_PRESET', 'auction_uploads')
logger.info(f"Cloudinary configured for unsigned uploads: {CLOUDINARY_CLOUD_NAME}")


def _store_user(uid: str) -> Optional[dict]:
    if _USE_POSTGRES and _pg:
        return _pg.get_user(uid)
    if db:
        doc = db.collection('users').document(uid).get()
        if doc.exists:
            return doc.to_dict()
    return None


# Helper function to check event ownership
async def check_event_ownership(event_id: str, current_user: dict) -> bool:
    """Check if the current user owns the event"""
    try:
        # Super admins can access all events (check store role first)
        user_data = _store_user(current_user['uid'])
        user_role = (user_data or {}).get('role') or current_user.get('role', '')
        if user_role == 'super_admin':
            return True

        if _USE_POSTGRES and _pg:
            event_data = _pg.get_event(event_id)
            if not event_data:
                raise HTTPException(status_code=404, detail="Event not found")
            return event_data.get('created_by', '') == current_user['uid']

        if not db:
            return False
        
        event_doc = db.collection('events').document(event_id).get()
        if not event_doc.exists:
            raise HTTPException(status_code=404, detail="Event not found")
        
        event_data = event_doc.to_dict()
        created_by = event_data.get('created_by', '')
        return created_by == current_user['uid']
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error checking event ownership: {str(e)}")
        return False

async def require_event_access(event_id: str, current_user: dict = Depends(require_event_organizer)) -> dict:
    """Require event organizer role and event ownership"""
    if not await check_event_ownership(event_id, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only access events you created"
        )
    return current_user


def _txn_snapshot(transaction, ref):
    """One document snapshot from a Firestore transaction read.

    In google-cloud-firestore 2.21.0 (pinned in requirements.txt),
    Transaction.get() returns a *generator* of snapshots (it delegates
    to Client.get_all), not a single DocumentSnapshot — so
    ``transaction.get(ref).exists`` raises
    ``AttributeError: 'generator' object has no attribute 'exists'``.
    Take the single yielded value; it is None when the document does
    not exist.
    """
    return next(transaction.get(ref), None)


# ---------------------------------------------------------------------------
# Voucher helpers (issue #40). Vouchers are scoped to ONE event; every
# discount is computed server-side from the event fee + the stored voucher
# — the client-sent amount is never trusted (same rule as the fee itself).
# ---------------------------------------------------------------------------

def _load_event_dict(event_id: str):
    """Event as a plain dict from the active backend, or None."""
    if _USE_POSTGRES and _pg:
        return _pg.get_event(event_id)
    if not db:
        return None
    doc = db.collection('events').document(event_id).get()
    return doc.to_dict() if doc.exists else None


def _load_voucher_by_code(event_id: str, code: str):
    """Voucher dict for (event, code), or None. Codes are stored upper-cased."""
    code = normalize_code(code)
    if not code:
        return None
    if _USE_POSTGRES and _pg:
        return _pg.get_voucher_by_code(event_id, code)
    if not db:
        return None
    docs = db.collection('vouchers').where('event_id', '==', event_id).stream()
    for d in docs:
        data = d.to_dict()
        if (data.get('code') or '') == code:
            return data
    return None


def _load_voucher_by_id(event_id: str, voucher_id: str):
    """Voucher dict by id, or None (also None when it belongs to another event)."""
    if _USE_POSTGRES and _pg:
        v = _pg.get_voucher(voucher_id)
    elif db:
        doc = db.collection('vouchers').document(voucher_id).get()
        v = doc.to_dict() if doc.exists else None
    else:
        return None
    if not v or v.get('event_id') != event_id:
        return None
    return v


def _voucher_to_response(v: dict) -> dict:
    """Normalise a stored voucher dict to the API shape (ISO strings)."""
    def _iso(value):
        if value is None:
            return None
        if isinstance(value, datetime):
            return value.isoformat()
        return value
    return {
        'id': v.get('id'),
        'event_id': v.get('event_id'),
        'code': v.get('code'),
        'type': v.get('type'),
        'value': v.get('value'),
        'max_uses': v.get('max_uses'),
        'used_count': v.get('used_count') or 0,
        'active': v.get('active', True),
        'expires_at': _iso(v.get('expires_at')),
        'created_by': v.get('created_by'),
        'created_at': _iso(v.get('created_at')),
        'label': v.get('label'),
    }


def _voucher_error_detail(reason: str) -> str:
    """User-facing message for a voucher failure reason. Existence of a
    code is never confirmed: not-found / wrong-event / inactive all read
    as the same generic message."""
    if reason == REASON_EXPIRED:
        return "Voucher code has expired"
    if reason == REASON_FULLY_USED:
        return "Voucher code has been fully used"
    return "Invalid voucher code"


def _validate_voucher_for_redemption(event_id: str, raw_code: str, fee: int):
    """Load + validate a voucher for server-side redemption. Raises
    HTTPException(400) on any failure. Returns (voucher, amount_due,
    discount_amount)."""
    voucher = _load_voucher_by_code(event_id, raw_code)
    valid, reason = validate_voucher(voucher, event_id)
    if not valid:
        raise HTTPException(status_code=400, detail=_voucher_error_detail(reason))
    fee = int(fee or 0)
    amount_due = compute_amount_due(fee, voucher['type'], voucher.get('value'))
    return voucher, amount_due, discount_amount(fee, voucher['type'], voucher.get('value'))


# ---------------------------------------------------------------------------
# Member / category pricing (issue #57).
#
# The event's registration_fee is the base price, common to all. The
# organizer's categories (in registration_form_config) change it per
# category picked; member-tiered categories charge the member price when
# the player's mobile matches either member source. The fee is always
# computed here, server-side — the client-sent amount is never trusted.
# ---------------------------------------------------------------------------

def _organizer_id_for_event(event_data: dict | None) -> str:
    """The organizer a member list / prior-registration check is keyed
    by: the uid that created the event."""
    return ((event_data or {}).get('created_by') or '')


def _is_listed_member(organizer_id: str, phone_normalized: str) -> bool:
    """Phone in the organizer's uploaded member list?"""
    if not organizer_id or not phone_normalized:
        return False
    if _USE_POSTGRES and _pg:
        return _pg.get_organizer_member(organizer_id, phone_normalized) is not None
    if not db:
        return False
    doc = db.collection('organizer_members').document(
        f"{organizer_id}_{phone_normalized}").get()
    return doc.exists


def _is_existing_player(organizer_id: str, phone_normalized: str) -> bool:
    """Phone has a prior non-rejected registration in any of this
    organizer's events? Phones are stored raw on registrations, so the
    comparison normalises each stored number in Python."""
    if not organizer_id or not phone_normalized:
        return False
    if _USE_POSTGRES and _pg:
        return _pg.has_prior_registration(organizer_id, phone_normalized)
    if not db:
        return False
    events = db.collection('events').where(
        'created_by', '==', organizer_id).stream()
    for ev in events:
        regs = db.collection('player_registrations').where(
            'event_id', '==', ev.id).stream()
        for r in regs:
            data = r.to_dict()
            if (data.get('status') or '') == 'rejected':
                continue
            if normalize_phone_number(data.get('contact_number')) == phone_normalized:
                return True
    return False


def _is_member(organizer_id: str, phone_normalized: str) -> bool:
    """Member = in the uploaded list OR a prior registration with this
    organizer. Either source counts."""
    return is_member_phone(
        listed=_is_listed_member(organizer_id, phone_normalized),
        existing_player=_is_existing_player(organizer_id, phone_normalized),
    )


def _resolve_category_fee(
    event_data: dict | None,
    category_id: str | None,
    raw_phone: str | None,
    *,
    require_category: bool = False,
):
    """Fee BEFORE any voucher for this category + phone.

    Returns (fee, is_member, category_dict_or_None). When the event has
    categories configured and require_category is set, a missing or
    unknown category id is a 400; without it (fee-quote preview) an
    unknown pick just falls back to the base fee.
    """
    payment_settings = (event_data or {}).get('payment_settings') or {}
    base_fee = int(payment_settings.get('registration_fee') or 0)
    cfg = resolve_registration_form_config(event_data)
    categories = cfg.get('categories') or []
    phone = normalize_phone_number(raw_phone)
    category = (
        resolve_registration_category(categories, category_id)
        if category_id
        else None
    )
    if categories and category is None:
        if require_category:
            raise HTTPException(
                status_code=400, detail="Select a registration category")
        # Phone-only preview (issue #59): no category picked yet, so the
        # fee is the base fee — but membership is still computed from
        # the phone, so the form can auto-identify the player before
        # they pick a category. (Was: forced False, so a member typing
        # their number first could never be identified.)
        member = _is_member(_organizer_id_for_event(event_data), phone) if phone else False
        return base_fee, member, None
    member = _is_member(_organizer_id_for_event(event_data), phone) if phone else False
    fee = category_price(base_fee, categories, category_id, member)
    return fee, member, category


# In-memory rate limit for the public preview endpoints (voucher validate
# + fee quote): 10 attempts per minute per IP. Best-effort (single
# process); the generic error message is the real enumeration defence,
# this just slows guessing.
_PREVIEW_ATTEMPTS: dict = {}
_PREVIEW_LIMIT = 10
_PREVIEW_WINDOW_S = 60.0


def _preview_rate_limited(client_ip: str) -> bool:
    now = time.monotonic()
    # Keep the table bounded: drop fully-expired entries once it grows.
    if len(_PREVIEW_ATTEMPTS) > 1000:
        for ip in [k for k, v in _PREVIEW_ATTEMPTS.items()
                   if not any(now - t < _PREVIEW_WINDOW_S for t in v)]:
            del _PREVIEW_ATTEMPTS[ip]
    attempts = [t for t in _PREVIEW_ATTEMPTS.get(client_ip, [])
                if now - t < _PREVIEW_WINDOW_S]
    if len(attempts) >= _PREVIEW_LIMIT:
        _PREVIEW_ATTEMPTS[client_ip] = attempts
        return True
    attempts.append(now)
    _PREVIEW_ATTEMPTS[client_ip] = attempts
    return False

def upload_google_drive_image_to_cloudinary(google_drive_url: str) -> Optional[str]:
    """
    Download image from Google Drive and upload to Cloudinary using unsigned uploads.
    Returns Cloudinary URL or None if upload fails.
    """
    if not google_drive_url or not isinstance(google_drive_url, str):
        return None
    
    try:
        # Extract file ID from Google Drive URL
        patterns = [
            r'drive\.google\.com/file/d/([a-zA-Z0-9_-]+)',
            r'drive\.google\.com/open\?id=([a-zA-Z0-9_-]+)',
            r'drive\.google\.com/uc\?id=([a-zA-Z0-9_-]+)',
            r'lh3\.googleusercontent\.com/d/([a-zA-Z0-9_-]+)',
            r'id=([a-zA-Z0-9_-]+)'
        ]
        
        file_id = None
        for pattern in patterns:
            match = re.search(pattern, google_drive_url)
            if match:
                file_id = match.group(1)
                break
        
        if not file_id:
            logger.warning(f"Could not extract file ID from URL: {google_drive_url}")
            return None
        
        # Try different Google Drive URL formats
        drive_urls = [
            f"https://lh3.googleusercontent.com/d/{file_id}",
            f"https://drive.google.com/uc?export=view&id={file_id}",
        ]
        
        image_data = None
        for url in drive_urls:
            try:
                response = requests.get(url, timeout=10)
                if response.status_code == 200 and response.headers.get('content-type', '').startswith('image/'):
                    image_data = response.content
                    break
            except Exception as e:
                logger.debug(f"Failed to fetch from {url}: {str(e)}")
                continue
        
        if not image_data:
            logger.warning(f"Could not download image from Google Drive: {file_id}")
            return None
        
        # Upload to Cloudinary using unsigned upload
        upload_url = f"https://api.cloudinary.com/v1_1/{CLOUDINARY_CLOUD_NAME}/image/upload"
        
        files = {'file': image_data}
        data = {
            'upload_preset': CLOUDINARY_UPLOAD_PRESET,
            'folder': 'auction_players',
            'resource_type': 'image'
        }
        
        response = requests.post(upload_url, files=files, data=data, timeout=30)
        
        if response.status_code == 200:
            result = response.json()
            cloudinary_url = result.get('secure_url')
            logger.info(f"Successfully uploaded image to Cloudinary: {cloudinary_url}")
            return cloudinary_url
        else:
            logger.error(f"Cloudinary upload failed: {response.status_code} - {response.text}")
            return None
        
    except Exception as e:
        logger.error(f"Error uploading to Cloudinary: {str(e)}")
        return None


def upload_data_uri_to_cloudinary(data_uri: str, folder: str = 'auction_players') -> Optional[str]:
    """
    Upload a base64 data URI image (e.g. 'data:image/jpeg;base64,...') to
    Cloudinary using unsigned uploads. Returns the Cloudinary secure URL,
    or None if the data URI is invalid or the upload fails.

    Used to rescue photos that were stored as data URIs when the Cloudinary
    upload failed at registration time — a data URI has no URL, so the Excel
    export can only show 'Photo attached (data URI, not exported)' for it.
    Once migrated, the export shows the real Cloudinary URL.
    """
    if not data_uri or not isinstance(data_uri, str):
        return None
    if not data_uri.startswith('data:'):
        return None
    try:
        # Split 'data:<mime>;base64,<payload>' — the payload is after the first comma.
        header, _, b64 = data_uri.partition(',')
        if not b64 or ';base64' not in header:
            logger.warning('Data URI is not base64-encoded, skipping Cloudinary upload')
            return None
        mime = header[5:].split(';')[0].strip().lower() or 'image/jpeg'
        ext = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif'}.get(mime, 'jpg')
        image_data = base64.b64decode(b64, validate=True)
    except Exception as e:
        logger.warning(f'Could not decode data URI for Cloudinary upload: {e}')
        return None
    try:
        upload_url = f'https://api.cloudinary.com/v1_1/{CLOUDINARY_CLOUD_NAME}/image/upload'
        files = {'file': (f'photo.{ext}', image_data)}
        data = {
            'upload_preset': CLOUDINARY_UPLOAD_PRESET,
            'folder': folder,
            'resource_type': 'image',
        }
        response = requests.post(upload_url, files=files, data=data, timeout=30)
        if response.status_code == 200:
            cloudinary_url = response.json().get('secure_url')
            logger.info(f'Successfully uploaded data URI image to Cloudinary: {cloudinary_url}')
            return cloudinary_url
        logger.error(f'Cloudinary upload failed: {response.status_code} - {response.text}')
        return None
    except Exception as e:
        logger.error(f'Error uploading data URI to Cloudinary: {e}')
        return None



        cloudinary_url = upload_result.get('secure_url')
        logger.info(f"Successfully uploaded image to Cloudinary: {cloudinary_url}")
        return cloudinary_url
        
    except Exception as e:
        logger.error(f"Error uploading to Cloudinary: {str(e)}")
        return None

# ============= AUTHENTICATION ROUTES =============

@api_router.post("/auth/register", response_model=TokenResponse)
async def register(user_data: UserCreate):
    """Register a new user with email/password"""
    try:
        # Create user in Firebase Auth
        user = firebase_auth.create_user(
            email=user_data.email,
            password=user_data.password,
            display_name=user_data.display_name
        )
        
        # Set custom claims for the user role
        firebase_auth.set_custom_user_claims(user.uid, {'role': user_data.role.value})
        
        # Store additional user data in Firestore
        user_doc = {
            'uid': user.uid,
            'email': user_data.email,
            'role': user_data.role.value,
            'display_name': user_data.display_name,
            'mobile_number': user_data.mobile_number,
            'team_id': user_data.team_id,
            'created_at': datetime.now(timezone.utc).isoformat()
        }
        
        if _USE_POSTGRES and _pg:
            _pg.upsert_user(user_doc)
        elif db:
            db.collection('users').document(user.uid).set(user_doc)
        
        # Send admin notification email to powerauction@inraylabs.com asynchronously
        try:
            from email_service import send_new_user_registration_notification
            import threading
            threading.Thread(target=send_new_user_registration_notification, args=(user_doc,), daemon=True).start()
        except Exception as notify_err:
            logger.error(f"Error triggering registration admin notification: {notify_err}")

        # Generate custom token
        custom_token = firebase_auth.create_custom_token(user.uid, {'role': user_data.role.value})
        
        return TokenResponse(
            token=custom_token.decode('utf-8'),
            user=UserResponse(**user_doc)
        )
    except Exception as e:
        logger.error(f"Registration error: {e}")
        raise HTTPException(status_code=400, detail=str(e))


class ContactSubmission(BaseModel):
    name: str
    email: str
    mobile: Optional[str] = None
    organization: Optional[str] = None
    sport: Optional[str] = None
    message: str
    # "signup" when the submission comes from the /signup league form
    # (plain contact messages omit it). Signup leads get an extra
    # notification to mslabba86@gmail.com on top of the admin one.
    source: Optional[str] = None


@api_router.post("/contact")
async def contact_submission(data: ContactSubmission):
    """Handle demo request / contact form submissions and notify admin"""
    try:
        from email_service import send_contact_form_notification, send_signup_lead_notification
        import threading

        contact_dict = data.dict()
        threading.Thread(target=send_contact_form_notification, args=(contact_dict,), daemon=True).start()
        if data.source == "signup":
            threading.Thread(target=send_signup_lead_notification, args=(contact_dict,), daemon=True).start()
        return {"success": True, "message": "Demo request received"}
    except Exception as e:
        logger.error(f"Contact submission error: {e}")
        raise HTTPException(status_code=500, detail="Failed to process contact request")


@api_router.post("/auth/forgot-password")
async def forgot_password(email: str):
    """Send password reset email"""
    try:
        from email_service import generate_reset_token, send_password_reset_email
        import threading
        
        # Check if user exists
        try:
            user = firebase_auth.get_user_by_email(email)
        except Exception:
            # Don't reveal if email exists or not (security best practice)
            return {"message": "If this email is registered, you will receive a password reset link shortly"}
        
        # Generate reset token
        token = generate_reset_token(email)
        
        # Create reset link
        reset_link = f"https://thepowerauction.com/reset-password?token={token}"
        
        # Send email in background thread to avoid timeout
        def send_email_background():
            try:
                send_password_reset_email(email, reset_link)
                logger.info(f"Password reset email sent successfully to {email}")
            except Exception as e:
                logger.error(f"Failed to send email to {email}: {e}")
        
        thread = threading.Thread(target=send_email_background)
        thread.daemon = True
        thread.start()
        
        # Return immediately without waiting for email
        return {"message": "Password reset email sent successfully"}
    except Exception as e:
        logger.error(f"Forgot password error: {e}")
        raise HTTPException(status_code=500, detail="Failed to process password reset request")

@api_router.post("/auth/reset-password")
async def reset_password(token: str, new_password: str):
    """Reset password using token"""
    try:
        from email_service import verify_reset_token
        
        # Verify token
        email = verify_reset_token(token)
        if not email:
            raise HTTPException(status_code=400, detail="Invalid or expired reset token")
        
        # Get user by email
        user = firebase_auth.get_user_by_email(email)
        
        # Update password
        firebase_auth.update_user(user.uid, password=new_password)
        
        return {"message": "Password reset successfully"}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Reset password error: {e}")
        raise HTTPException(status_code=500, detail="Failed to reset password")

@api_router.get("/auth/email-config-check")
async def check_email_config(current_user: dict = Depends(require_super_admin)):
    """Check email configuration (Super Admin only)"""
    try:
        import os
        smtp_user = os.getenv("SMTP_USER", "")
        smtp_password_set = bool(os.getenv("SMTP_PASSWORD", ""))
        
        return {
            "smtp_user": smtp_user,
            "smtp_password_configured": smtp_password_set,
            "smtp_host": "smtppro.zoho.in",
            "smtp_port": 465
        }
    except Exception as e:
        logger.error(f"Email config check error: {e}")
        raise HTTPException(status_code=500, detail="Failed to check email configuration")

@api_router.post("/auth/set-role")
async def set_user_role(uid: str, role: UserRole, current_user: dict = Depends(require_super_admin)):
    """Set user role (Super Admin only)"""
    try:
        # Update custom claims
        firebase_auth.set_custom_user_claims(uid, {'role': role.value})
        
        if _USE_POSTGRES and _pg:
            if not _pg.get_user(uid):
                raise HTTPException(status_code=404, detail="User not found")
            _pg.update_user(uid, {'role': role.value})
        elif db:
            db.collection('users').document(uid).update({'role': role.value})
        
        return {"message": "Role updated successfully"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/auth/me", response_model=UserResponse)
async def get_me(current_user: dict = Depends(get_current_user)):
    """Get current user info"""
    try:
        if _USE_POSTGRES and _pg:
            user_data = _pg.get_user(current_user['uid'])
            if user_data:
                try:
                    firebase_auth.set_custom_user_claims(
                        current_user['uid'],
                        {'role': user_data.get('role', 'event_organizer')},
                    )
                except Exception as claim_error:
                    print(f"Error setting custom claims: {claim_error}")
                return UserResponse(
                    uid=user_data.get('uid', current_user['uid']),
                    email=user_data.get('email', current_user.get('email', '')),
                    role=UserRole(user_data.get('role', 'event_organizer')),
                    display_name=user_data.get('display_name')
                    or current_user.get('name', current_user.get('email', '').split('@')[0]),
                    mobile_number=user_data.get('mobile_number'),
                    team_id=user_data.get('team_id'),
                )
            # Auto-create profile in Postgres for first login (local/staging)
            user_data = {
                'uid': current_user['uid'],
                'email': current_user.get('email', ''),
                'role': 'event_organizer',
                'display_name': current_user.get(
                    'name', current_user.get('email', '').split('@')[0]
                ),
                'mobile_number': None,
                'team_id': None,
            }
            _pg.upsert_user(user_data)
            return UserResponse(
                uid=user_data['uid'],
                email=user_data['email'],
                role=UserRole(user_data['role']),
                display_name=user_data['display_name'],
                mobile_number=None,
                team_id=None,
            )

        if db:
            user_doc = db.collection('users').document(current_user['uid']).get()
            if user_doc.exists:
                user_data = user_doc.to_dict()
                print(f"User data from Firestore: {user_data}")  # Debug log
                
                # Ensure custom claims are set in Firebase Auth
                try:
                    firebase_auth.set_custom_user_claims(current_user['uid'], {'role': user_data.get('role', 'event_organizer')})
                except Exception as claim_error:
                    print(f"Error setting custom claims: {claim_error}")
                
                return UserResponse(**user_data)
        
        # If user doesn't exist in Firestore, create them with default role
        user_data = {
            'uid': current_user['uid'],
            'email': current_user.get('email', ''),
            'role': 'event_organizer',  # Default role for new registrations
            'display_name': current_user.get('name', current_user.get('email', '').split('@')[0]),
            'mobile_number': None,
            'team_id': None
        }
        
        # Set custom claims in Firebase Auth
        try:
            firebase_auth.set_custom_user_claims(current_user['uid'], {'role': 'event_organizer'})
        except Exception as claim_error:
            print(f"Error setting custom claims: {claim_error}")
        
        # Save to Firestore
        if db:
            db.collection('users').document(current_user['uid']).set(user_data)
        
        return UserResponse(**user_data)
    except Exception as e:
        print(f"Error in get_me: {str(e)}")  # Debug log
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/auth/promote-to-admin")
async def promote_to_admin(current_user: dict = Depends(get_current_user)):
    """Temporary endpoint to promote current user to super admin"""
    try:
        if _USE_POSTGRES and _pg:
            if not _pg.get_user(current_user['uid']):
                _pg.upsert_user({
                    'uid': current_user['uid'],
                    'email': current_user.get('email') or f"{current_user['uid']}@unknown.local",
                    'role': 'super_admin',
                    'display_name': current_user.get('name'),
                })
            else:
                _pg.update_user(current_user['uid'], {'role': 'super_admin'})
            try:
                firebase_auth.set_custom_user_claims(current_user['uid'], {'role': 'super_admin'})
            except Exception as claim_error:
                logger.warning(f"Could not set Firebase claims: {claim_error}")
            return {"message": "User promoted to super admin successfully"}

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Update user role to super_admin
        user_ref = db.collection('users').document(current_user['uid'])
        user_ref.update({'role': 'super_admin'})
        
        print(f"Promoted user {current_user['uid']} to super_admin")
        
        return {"message": "User promoted to super admin successfully"}
    except HTTPException:
        raise
    except Exception as e:
        print(f"Error promoting user: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/auth/users")
async def get_all_users(current_user: dict = Depends(require_super_admin)):
    """Get all registered users (Super Admin only)"""
    try:
        if _USE_POSTGRES and _pg:
            users = _pg.list_users(order_desc=True)
            for u in users:
                u['id'] = u.get('uid') or u.get('id')
            logger.info(f"Retrieved {len(users)} users (postgres)")
            return users

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Fetch all users from Firestore, ordered by creation date (newest first)
        users_ref = db.collection('users').order_by('created_at', direction=firestore.Query.DESCENDING).stream()
        
        users = []
        for user_doc in users_ref:
            user_data = user_doc.to_dict()
            user_data['id'] = user_doc.id
            users.append(user_data)
        
        logger.info(f"Retrieved {len(users)} users")
        return users
    except Exception as e:
        logger.error(f"Error fetching users: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))

@api_router.put("/auth/users/{user_id}")
async def update_user(user_id: str, user_data: dict, current_user: dict = Depends(require_super_admin)):
    """Update user details (Super Admin only)"""
    try:
        # Update allowed fields
        update_data = {}
        if 'display_name' in user_data:
            update_data['display_name'] = user_data['display_name']
        if 'mobile_number' in user_data:
            update_data['mobile_number'] = user_data['mobile_number']
        if 'role' in user_data:
            update_data['role'] = user_data['role']
            try:
                firebase_auth.set_custom_user_claims(user_id, {'role': user_data['role']})
            except Exception as claim_error:
                logger.error(f"Error setting custom claims: {claim_error}")

        if _USE_POSTGRES and _pg:
            if not _pg.get_user(user_id):
                raise HTTPException(status_code=404, detail="User not found")
            if update_data:
                _pg.update_user(user_id, update_data)
                logger.info(f"Updated user {user_id} (postgres)")
            return {"message": "User updated successfully", "updated_fields": list(update_data.keys())}

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        user_ref = db.collection('users').document(user_id)
        user_doc = user_ref.get()
        
        if not user_doc.exists:
            raise HTTPException(status_code=404, detail="User not found")
        
        if update_data:
            user_ref.update(update_data)
            logger.info(f"Updated user {user_id}")
        
        return {"message": "User updated successfully", "updated_fields": list(update_data.keys())}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error updating user: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))

@api_router.delete("/auth/users/{user_id}")
async def delete_user(user_id: str, current_user: dict = Depends(require_super_admin)):
    """Delete user (Super Admin only)"""
    try:
        # Prevent deleting yourself
        if user_id == current_user['uid']:
            raise HTTPException(status_code=400, detail="Cannot delete your own account")

        if _USE_POSTGRES and _pg:
            try:
                _pg.delete_user(user_id)
            except ValueError:
                raise HTTPException(status_code=404, detail="User not found")
            try:
                firebase_auth.delete_user(user_id)
                logger.info(f"Deleted user {user_id} from Firebase Auth")
            except Exception as auth_error:
                logger.warning(f"Could not delete user from Firebase Auth: {auth_error}")
            return {"message": "User deleted successfully"}

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Delete from Firestore
        user_ref = db.collection('users').document(user_id)
        user_doc = user_ref.get()
        
        if not user_doc.exists:
            raise HTTPException(status_code=404, detail="User not found")
        
        user_ref.delete()
        
        # Try to delete from Firebase Auth (optional, may fail if user has special protections)
        try:
            firebase_auth.delete_user(user_id)
            logger.info(f"Deleted user {user_id} from Firebase Auth")
        except Exception as auth_error:
            logger.warning(f"Could not delete user from Firebase Auth: {auth_error}")
        
        logger.info(f"Deleted user {user_id}")
        return {"message": "User deleted successfully"}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error deleting user: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/auth/users/create")
async def create_user_by_admin(user_data: UserCreate, current_user: dict = Depends(require_super_admin)):
    """Create a new user (Super Admin only)"""
    try:
        if not _USE_POSTGRES and not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Create user in Firebase Auth
        try:
            firebase_user = firebase_auth.create_user(
                email=user_data.email,
                password=user_data.password,
                display_name=user_data.display_name
            )
        except Exception as auth_error:
            error_msg = str(auth_error)
            if 'EMAIL_EXISTS' in error_msg:
                raise HTTPException(status_code=400, detail="Email already exists")
            raise HTTPException(status_code=400, detail=f"Failed to create user: {error_msg}")
        
        # Set custom claims
        try:
            firebase_auth.set_custom_user_claims(firebase_user.uid, {'role': user_data.role.value})
        except Exception as claim_error:
            logger.error(f"Error setting custom claims: {claim_error}")
        
        # Create user document in active backend
        user_doc = {
            'uid': firebase_user.uid,
            'email': user_data.email,
            'role': user_data.role.value,
            'display_name': user_data.display_name,
            'mobile_number': user_data.mobile_number,
            'team_id': user_data.team_id,
            'created_at': datetime.now(timezone.utc).isoformat()
        }

        if _USE_POSTGRES and _pg:
            _pg.upsert_user(user_doc)
        else:
            db.collection('users').document(firebase_user.uid).set(user_doc)
        
        logger.info(f"Created new user: {firebase_user.uid} with role: {user_data.role.value}")
        return {"message": "User created successfully", "uid": firebase_user.uid}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating user: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))

# ============= EVENT ROUTES =============

@api_router.post("/auctions", response_model=Event)
async def create_auction(event_data: EventCreate, current_user: dict = Depends(require_event_organizer)):
    """Create a new auction"""
    try:
        organizer_name = None
        organizer_mobile = None
        user_data = _store_user(current_user['uid'])
        if user_data:
            organizer_name = user_data.get('display_name')
            organizer_mobile = user_data.get('mobile_number')

        event_id = str(uuid.uuid4())
        event_doc = {
            'id': event_id,
            'name': event_data.name,
            'date': event_data.date,
            'status': AuctionStatus.NOT_STARTED.value,
            'rules': event_data.rules.model_dump(),
            'description': event_data.description,
            'logo_url': event_data.logo_url,
            'organizer_logo_url': event_data.organizer_logo_url,
            'banner_url': event_data.banner_url,
            'created_at': datetime.now(timezone.utc).isoformat(),
            'created_by': current_user['uid'],
            'organizer_name': organizer_name,
            'organizer_mobile': organizer_mobile,
            'payment_settings': event_data.payment_settings.model_dump() if event_data.payment_settings else {'collect_payment': False, 'registration_fee': None},
            'has_registration_limit': event_data.has_registration_limit,
            'registration_limit': event_data.registration_limit,
            'serial_starting_number': event_data.serial_starting_number or 1,
            # Player-card template config (issue #92); None = never
            # configured (frontend shows every field). Firestore stores
            # the dict as-is; Postgres stores it in the JSONB column.
            'player_card_config': event_data.player_card_config,
            'registration_form_config': (
                event_data.registration_form_config.model_dump()
                if event_data.registration_form_config
                else None
            ),
        }
        if not event_doc.get('registration_form_config'):
            from app.registration_form import default_registration_form_config
            event_doc['registration_form_config'] = default_registration_form_config()

        if _USE_POSTGRES and _pg:
            created = _pg.create_event(event_doc)
            created = dict(created)
            created['rules'] = EventRules(**(created.get('rules') or {}))
            return Event(**created)

        if db:
            db.collection('events').document(event_id).set(event_doc)

        return Event(**event_doc)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/auctions", response_model=List[Event])
async def get_auctions(current_user: dict = Depends(get_current_user)):
    """Get auctions - all auctions for super admin, only owned auctions for auction organizers"""
    try:
        if _USE_POSTGRES and _pg:
            user = _pg.get_user(current_user['uid'])
            user_role = (user or {}).get('role', 'viewer')
            events = _pg.list_events_for_user(current_user['uid'], user_role)
            result = []
            for event_data in events:
                rules = event_data.get('rules') or {}
                result.append(Event(**{**event_data, 'rules': EventRules(**rules)}))
            return result

        if not db:
            return []
        
        # Get user role from Firestore
        user_doc = db.collection('users').document(current_user['uid']).get()
        user_role = 'viewer'  # default
        if user_doc.exists:
            user_data = user_doc.to_dict()
            user_role = user_data.get('role', 'viewer')
        
        # Super admins see all events
        if user_role == 'super_admin':
            events = db.collection('events').order_by('created_at', direction='DESCENDING').stream()
        # Event organizers see only their own events
        elif user_role == 'event_organizer':
            events = db.collection('events').where('created_by', '==', current_user['uid']).order_by('created_at', direction='DESCENDING').stream()
        else:
            # Other roles can see all events (for now)
            events = db.collection('events').order_by('created_at', direction='DESCENDING').stream()
            
        return [Event(**{**event.to_dict(), 'rules': EventRules(**event.to_dict()['rules'])}) for event in events]
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/auctions/{event_id}", response_model=Event)
async def get_auction(event_id: str):
    """Get auction by ID"""
    try:
        if _USE_POSTGRES and _pg:
            event_data = _pg.get_event(event_id)
            if not event_data:
                raise HTTPException(status_code=404, detail="Event not found")
            event_data = dict(event_data)
            event_data['rules'] = EventRules(**(event_data.get('rules') or {}))
            return Event(**event_data)

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        event_doc = db.collection('events').document(event_id).get()
        if not event_doc.exists:
            raise HTTPException(status_code=404, detail="Event not found")
        
        event_data = event_doc.to_dict()
        event_data['rules'] = EventRules(**event_data['rules'])
        return Event(**event_data)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.put("/auctions/{event_id}")
async def update_auction(event_id: str, event_data: EventCreate, current_user: dict = Depends(require_event_organizer)):
    """Update auction - only auction owner can update"""
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only update events you created"
            )

        fields = {
            'name': event_data.name,
            'date': event_data.date,
            'rules': event_data.rules.model_dump(),
            'description': event_data.description,
            'logo_url': event_data.logo_url,
            'organizer_logo_url': event_data.organizer_logo_url,
            'banner_url': event_data.banner_url,
            'payment_settings': event_data.payment_settings.model_dump() if event_data.payment_settings else {'collect_payment': False, 'registration_fee': None},
            'has_registration_limit': event_data.has_registration_limit,
            'registration_limit': event_data.registration_limit,
        }
        # serial_starting_number is Optional on EventCreate: None means
        # "leave unchanged", so a settings save that omits it cannot
        # clobber a configured start back to 1 (issue #91).
        if event_data.serial_starting_number is not None:
            fields['serial_starting_number'] = event_data.serial_starting_number
        # Player-card template config (issue #92): same None-means-
        # unchanged rule as serial_starting_number, so a settings save
        # that omits the card config cannot clobber it.
        if event_data.player_card_config is not None:
            fields['player_card_config'] = event_data.player_card_config
        if event_data.registration_form_config is not None:
            fields['registration_form_config'] = event_data.registration_form_config.model_dump()

        if _USE_POSTGRES and _pg:
            _pg.update_event(event_id, fields)
            return {"message": "Auction updated successfully"}

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")

        db.collection('events').document(event_id).update(fields)
        return {"message": "Auction updated successfully"}

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@api_router.put("/auctions/{event_id}/board-theme")
async def update_board_theme(event_id: str, payload: BoardThemeUpdate, current_user: dict = Depends(require_event_organizer)):
    """Set the display-board template for an event (issue #95).

    One of ``midnight`` / ``emerald`` / ``royal``; stored on the Event
    record so both boards (organizer ``/display/:eventId`` and public
    ``/live/:token/player``) pick it up on their next poll. Separate from
    the full-event PUT so an event edit can never reset the choice.
    Unknown ids are rejected (400) rather than silently coerced.
    """
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only update events you created"
            )

        theme = (payload.board_theme or "").strip().lower()
        if theme not in BOARD_THEME_IDS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unknown board theme: {payload.board_theme!r}. Choose one of: {', '.join(BOARD_THEME_IDS)}"
            )

        if _USE_POSTGRES and _pg:
            _pg.update_event(event_id, {"board_theme": theme})
            return {"message": "Board theme updated successfully", "board_theme": theme}

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")

        db.collection('events').document(event_id).update({"board_theme": theme})
        return {"message": "Board theme updated successfully", "board_theme": theme}

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


DISPLAY_MODE_IDS = ("player", "teams")


def normalize_display_mode(mode) -> Optional[str]:
    """Strip/lowercase a display-mode value; None when it is not a known mode."""
    if not isinstance(mode, str):
        return None
    cleaned = mode.strip().lower()
    return cleaned if cleaned in DISPLAY_MODE_IDS else None


@api_router.post("/events/{event_id}/display-mode")
async def update_display_mode(event_id: str, payload: DisplayModeUpdate, current_user: dict = Depends(require_event_organizer)):
    """Set the display-board mode for an event (player card vs teams board).

    ``player`` shows the player card on the board; ``teams`` shows the
    multi-team scoreboard. Stored on the auction_state record (Postgres
    ``raw_firestore`` meta / Firestore doc) so both boards pick it up on
    their next poll. Organizer-only; unknown modes are rejected (400)
    rather than silently coerced.
    """
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only update events you created"
            )

        mode = normalize_display_mode(payload.mode)
        if mode is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unknown display mode: {payload.mode!r}. Choose one of: {', '.join(DISPLAY_MODE_IDS)}"
            )

        if _USE_POSTGRES and _pg:
            state = _pg.set_display_mode(event_id, mode)
            return {"message": "Display mode updated successfully", "display_mode": state.get("display_mode") or mode}

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")

        auction_state_id = f"auction_{event_id}"
        state_ref = db.collection("auction_state").document(auction_state_id)
        state_doc = state_ref.get()
        if state_doc.exists:
            state_ref.update({"display_mode": mode})
        else:
            state_ref.set(
                {
                    "id": auction_state_id,
                    "event_id": event_id,
                    "status": AuctionStatus.NOT_STARTED.value,
                    "timer_duration": 60,
                    "display_mode": mode,
                    "bid_history": [],
                },
                merge=True,
            )
        return {"message": "Display mode updated successfully", "display_mode": mode}

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

# ============= CATEGORY ROUTES =============

@api_router.post("/categories", response_model=Category)
async def create_category(category_data: CategoryCreate, current_user: dict = Depends(require_event_organizer)):
    """Create a new category - only event owner can create"""
    try:
        # Check if user owns the event this category belongs to
        if not await check_event_ownership(category_data.event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only create categories for events you created"
            )
        
        category_id = str(uuid.uuid4())
        category_doc = {
            'id': category_id,
            **category_data.model_dump()
        }

        if _USE_POSTGRES and _pg:
            return Category(**_pg.create_category(category_doc))

        if db:
            db.collection('categories').document(category_id).set(category_doc)
        
        return Category(**category_doc)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/categories/event/{event_id}", response_model=List[Category])
async def get_event_categories(event_id: str):
    """Get categories for an event"""
    try:
        if _USE_POSTGRES and _pg:
            result = []
            for cat_data in _pg.list_categories(event_id):
                if 'base_price' not in cat_data or cat_data['base_price'] is None:
                    cat_data['base_price'] = cat_data.get('base_price_min', 50000)
                cat_data.pop('base_price_min', None)
                cat_data.pop('base_price_max', None)
                try:
                    result.append(Category(**cat_data))
                except Exception as model_error:
                    logger.error(f"Failed to create Category from data: {cat_data}, error: {model_error}")
            return result

        if not db:
            return []
        
        categories = db.collection('categories').where('event_id', '==', event_id).stream()
        
        result = []
        for cat in categories:
            cat_data = cat.to_dict()
            
            # Handle transition from old model to new model
            if 'base_price' not in cat_data:
                # If base_price doesn't exist, use base_price_min as fallback
                cat_data['base_price'] = cat_data.get('base_price_min', 50000)
            
            # Remove old fields that are no longer in the model
            cat_data.pop('base_price_min', None)
            cat_data.pop('base_price_max', None)
            
            try:
                result.append(Category(**cat_data))
            except Exception as model_error:
                logger.error(f"Failed to create Category from data: {cat_data}, error: {model_error}")
                continue
                
        return result
    except Exception as e:
        logger.error(f"Error fetching categories for event {event_id}: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/public/auctions")
async def get_public_auctions():
    """Public share data for all auctions: only the fields link previews
    need (id, name, description, banner/logo). No auth — the same data is
    already visible on the public registration pages. Consumed by the
    frontend's generate-event-pages build step."""
    try:
        if _USE_POSTGRES and _pg:
            events = _pg.list_all_events()
        else:
            if not db:
                return []
            events = [d.to_dict() for d in db.collection('events').stream()]
        return [{
            'id': e.get('id'),
            'name': e.get('name'),
            'description': e.get('description'),
            'banner_url': e.get('banner_url'),
            'logo_url': e.get('logo_url'),
        } for e in events if e.get('id') and e.get('name')]
    except Exception as e:
        logger.error(f"Error listing public auctions: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))


@api_router.get("/auctions/{event_id}/categories", response_model=List[Category])
async def get_categories_for_auction(event_id: str):
    """Get categories for an auction (alternative endpoint)"""
    return await get_event_categories(event_id)

@api_router.put("/categories/{category_id}", response_model=Category)
async def update_category(category_id: str, category_data: CategoryCreate, current_user: dict = Depends(require_event_organizer)):
    """Update a category - only event owner can update"""
    try:
        if _USE_POSTGRES and _pg:
            existing_category = _pg.get_category(category_id)
            if not existing_category:
                raise HTTPException(status_code=404, detail="Category not found")
            if not await check_event_ownership(existing_category['event_id'], current_user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You can only update categories for events you created"
                )
            updated_data = {
                'name': category_data.name,
                'description': category_data.description,
                'min_players': category_data.min_players,
                'max_players': category_data.max_players,
                'color': category_data.color,
                'base_price': category_data.base_price,
                'event_id': category_data.event_id
            }
            return Category(**_pg.update_category(category_id, updated_data))

        if not db:
            raise HTTPException(status_code=500, detail="Database not available")
        
        # Check if category exists and get its event_id
        category_doc = db.collection('categories').document(category_id).get()
        if not category_doc.exists:
            raise HTTPException(status_code=404, detail="Category not found")
        
        existing_category = category_doc.to_dict()
        
        # Check if user owns the event this category belongs to
        if not await check_event_ownership(existing_category['event_id'], current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only update categories for events you created"
            )
        
        # Update category data
        updated_data = {
            'name': category_data.name,
            'description': category_data.description,
            'min_players': category_data.min_players,
            'max_players': category_data.max_players,
            'color': category_data.color,
            'base_price': category_data.base_price,
            'event_id': category_data.event_id
        }
        
        db.collection('categories').document(category_id).update(updated_data)
        
        # If base_price changed, update all players in this category
        new_base_price = updated_data.get('base_price')
        old_base_price = existing_category.get('base_price')
        
        if new_base_price is not None and new_base_price != old_base_price:
            logger.info(f"Base price changed for category {category_id} from {old_base_price} to {new_base_price}. Updating players...")
            try:
                players_ref = db.collection('players').where('category_id', '==', category_id).stream()
                
                batch = db.batch()
                count = 0
                total_updated = 0
                
                for player in players_ref:
                    batch.update(player.reference, {'base_price': new_base_price})
                    count += 1
                    total_updated += 1
                    
                    # Firestore batch limit is 500
                    if count >= 400:
                        batch.commit()
                        batch = db.batch()
                        count = 0
                
                if count > 0:
                    batch.commit()
                
                logger.info(f"Successfully updated base_price for {total_updated} players in category {category_id}")
            except Exception as player_update_error:
                logger.error(f"Failed to update players for category {category_id}: {str(player_update_error)}")
                # We don't raise here to avoid failing the category update itself, 
                # but in production you might want more robust error handling
        
        # Get updated category
        updated_doc = db.collection('categories').document(category_id).get()
        return Category(**updated_doc.to_dict())
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.delete("/categories/{category_id}")
async def delete_category(category_id: str, current_user: dict = Depends(require_event_organizer)):
    """Delete a category - only event owner can delete"""
    try:
        if _USE_POSTGRES and _pg:
            category_data = _pg.get_category(category_id)
            if not category_data:
                raise HTTPException(status_code=404, detail="Category not found")
            if not await check_event_ownership(category_data['event_id'], current_user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You can only delete categories for events you created"
                )
            _pg.delete_category(category_id)
            return {"message": "Category deleted successfully"}

        if not db:
            raise HTTPException(status_code=500, detail="Database not available")
        
        # Check if category exists and get its event_id
        category_doc = db.collection('categories').document(category_id).get()
        if not category_doc.exists:
            raise HTTPException(status_code=404, detail="Category not found")
        
        category_data = category_doc.to_dict()
        
        # Check if user owns the event this category belongs to
        if not await check_event_ownership(category_data['event_id'], current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only delete categories for events you created"
            )
        
        # Delete all players in this category first
        players = db.collection('players').where('category_id', '==', category_id).stream()
        for player in players:
            db.collection('players').document(player.id).delete()
        
        # Delete the category
        db.collection('categories').document(category_id).delete()
        
        return {"message": "Category and associated players deleted successfully"}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

# ============= TEAM ROUTES =============

@api_router.post("/teams", response_model=Team)
async def create_team(team_data: TeamCreate, current_user: dict = Depends(require_event_organizer)):
    """Create a new team - only event owner can create"""
    try:
        # Check if user owns the event this team belongs to
        if not await check_event_ownership(team_data.event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only create teams for events you created"
            )
        team_id = str(uuid.uuid4())
        admin_uid = None

        if _USE_POSTGRES and _pg:
            if team_data.admin_email:
                user = _pg.get_user_by_email(team_data.admin_email)
                if not user:
                    raise HTTPException(status_code=404, detail=f"User with email {team_data.admin_email} not found")
                admin_uid = user.get('uid') or user.get('id')
            team_doc = {
                'id': team_id,
                'name': team_data.name,
                'event_id': team_data.event_id,
                'budget': team_data.budget,
                'spent': 0,
                'remaining': team_data.budget,
                'max_squad_size': team_data.max_squad_size,
                'logo_url': team_data.logo_url,
                'color': team_data.color,
                'admin_uid': admin_uid,
                'admin_email': team_data.admin_email,
                'players_count': 0
            }
            return Team(**_pg.create_team(team_doc))

        # If admin_email is provided, find the user and get their UID
        if team_data.admin_email and db:
            users = db.collection('users').where('email', '==', team_data.admin_email).limit(1).stream()
            user_list = list(users)
            if user_list:
                admin_uid = user_list[0].to_dict().get('uid')
                # Update user's team_id
                db.collection('users').document(admin_uid).update({'team_id': team_id})
            else:
                raise HTTPException(status_code=404, detail=f"User with email {team_data.admin_email} not found")
        
        team_doc = {
            'id': team_id,
            'name': team_data.name,
            'event_id': team_data.event_id,
            'budget': team_data.budget,
            'spent': 0,
            'remaining': team_data.budget,
            'max_squad_size': team_data.max_squad_size,
            'logo_url': team_data.logo_url,
            'color': team_data.color,
            'admin_uid': admin_uid,
            'admin_email': team_data.admin_email,
            'players_count': 0
        }
        
        if db:
            db.collection('teams').document(team_id).set(team_doc)
        
        return Team(**team_doc)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.put("/teams/{team_id}", response_model=Team)
async def update_team(team_id: str, team_data: TeamCreate, current_user: dict = Depends(require_event_organizer)):
    """Update a team"""
    try:
        if _USE_POSTGRES and _pg:
            old_team_data = _pg.get_team(team_id)
            if not old_team_data:
                raise HTTPException(status_code=404, detail="Team not found")
            if not await check_event_ownership(team_data.event_id, current_user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You can only update teams for events you created"
                )
            admin_uid = None
            if team_data.admin_email:
                if team_data.admin_email != old_team_data.get('admin_email'):
                    user = _pg.get_user_by_email(team_data.admin_email)
                    if not user:
                        raise HTTPException(status_code=404, detail=f"User with email {team_data.admin_email} not found")
                    admin_uid = user.get('uid') or user.get('id')
                    _pg.set_user_team(admin_uid, team_id)
                    if old_team_data.get('admin_uid'):
                        _pg.set_user_team(old_team_data['admin_uid'], None)
                else:
                    admin_uid = old_team_data.get('admin_uid')
            else:
                if old_team_data.get('admin_uid'):
                    _pg.set_user_team(old_team_data['admin_uid'], None)
            update_data = {
                'name': team_data.name,
                'budget': team_data.budget,
                'remaining': team_data.budget - old_team_data.get('spent', 0),
                'max_squad_size': team_data.max_squad_size,
                'logo_url': team_data.logo_url,
                'color': team_data.color,
                'admin_uid': admin_uid,
                'admin_email': team_data.admin_email
            }
            return Team(**_pg.update_team(team_id, update_data))

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Check if team exists
        team_doc = db.collection('teams').document(team_id).get()
        if not team_doc.exists:
            raise HTTPException(status_code=404, detail="Team not found")
        
        team_existing = team_doc.to_dict()
        
        # Check if user owns the event
        if not await check_event_ownership(team_data.event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only update teams for events you created"
            )
        
        admin_uid = None
        old_team_data = team_doc.to_dict()
        
        # Handle admin assignment changes
        if team_data.admin_email:
            if team_data.admin_email != old_team_data.get('admin_email'):
                # New admin assignment
                users = db.collection('users').where('email', '==', team_data.admin_email).limit(1).stream()
                user_list = list(users)
                if user_list:
                    admin_uid = user_list[0].to_dict().get('uid')
                    # Update new admin's team_id
                    db.collection('users').document(admin_uid).update({'team_id': team_id})
                    
                    # Clear old admin's team_id if exists
                    if old_team_data.get('admin_uid'):
                        db.collection('users').document(old_team_data['admin_uid']).update({'team_id': None})
                else:
                    raise HTTPException(status_code=404, detail=f"User with email {team_data.admin_email} not found")
            else:
                admin_uid = old_team_data.get('admin_uid')
        else:
            # Clear admin assignment
            if old_team_data.get('admin_uid'):
                db.collection('users').document(old_team_data['admin_uid']).update({'team_id': None})
        
        # Update team document
        update_data = {
            'name': team_data.name,
            'budget': team_data.budget,
            'remaining': team_data.budget - old_team_data.get('spent', 0),
            'max_squad_size': team_data.max_squad_size,
            'logo_url': team_data.logo_url,
            'color': team_data.color,
            'admin_uid': admin_uid,
            'admin_email': team_data.admin_email
        }
        
        db.collection('teams').document(team_id).update(update_data)
        
        # Return updated team
        updated_team_doc = db.collection('teams').document(team_id).get()
        return Team(**updated_team_doc.to_dict())
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/teams/event/{event_id}", response_model=List[Team])
async def get_event_teams(event_id: str):
    """Get teams for an event with accurate player statistics"""
    try:
        if _USE_POSTGRES and _pg:
            return [Team(**t) for t in _pg.list_teams(event_id)]

        if not db:
            return []
        
        teams = db.collection('teams').where('event_id', '==', event_id).stream()
        result_teams = []
        
        for team_doc in teams:
            team_data = team_doc.to_dict()
            team_id = team_data['id']
            
            # Calculate actual players count and spent amount from sold players
            sold_players = db.collection('players').where('sold_to_team_id', '==', team_id).stream()
            
            actual_players_count = 0
            actual_spent = 0
            
            for player_doc in sold_players:
                player_data = player_doc.to_dict()
                if player_data.get('status') == 'sold' and player_data.get('sold_price'):
                    actual_players_count += 1
                    actual_spent += player_data['sold_price']
            
            # Update the team data with accurate values
            team_data['players_count'] = actual_players_count
            team_data['spent'] = actual_spent
            team_data['remaining'] = team_data['budget'] - actual_spent
            
            # Update the database with correct values if they differ
            if (team_doc.to_dict().get('players_count', 0) != actual_players_count or 
                team_doc.to_dict().get('spent', 0) != actual_spent):
                db.collection('teams').document(team_id).update({
                    'players_count': actual_players_count,
                    'spent': actual_spent,
                    'remaining': team_data['remaining']
                })
            
            result_teams.append(Team(**team_data))
        
        return result_teams
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/users/available-admins", response_model=List[UserResponse])
async def get_available_team_admins(current_user: dict = Depends(require_super_admin)):
    """Get users who can be assigned as team admins"""
    try:
        if _USE_POSTGRES and _pg:
            return [UserResponse(**u) for u in _pg.list_available_team_admins()]

        if not db:
            return []
        
        # Get users with role 'team_admin' who don't have a team assigned
        users = db.collection('users').where('role', '==', 'team_admin').stream()
        available_users = []
        
        for user in users:
            user_data = user.to_dict()
            if not user_data.get('team_id'):  # User not assigned to any team
                available_users.append(UserResponse(**user_data))
        
        return available_users
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/teams/{team_id}", response_model=Team)
async def get_team(team_id: str):
    """Get team by ID with accurate player statistics"""
    try:

        if _USE_POSTGRES and _pg:
            team_data = _pg.get_team(team_id)
            if not team_data:
                raise HTTPException(status_code=404, detail="Team not found")
            return Team(**team_data)
        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        team_doc = db.collection('teams').document(team_id).get()
        if not team_doc.exists:
            raise HTTPException(status_code=404, detail="Team not found")
        
        team_data = team_doc.to_dict()
        
        # Calculate actual players count and spent amount from sold players
        sold_players = db.collection('players').where('sold_to_team_id', '==', team_id).stream()
        
        actual_players_count = 0
        actual_spent = 0
        
        for player_doc in sold_players:
            player_data = player_doc.to_dict()
            if player_data.get('status') == 'sold' and player_data.get('sold_price'):
                actual_players_count += 1
                actual_spent += player_data['sold_price']
        
        # Update the team data with accurate values
        team_data['players_count'] = actual_players_count
        team_data['spent'] = actual_spent
        team_data['remaining'] = team_data['budget'] - actual_spent
        
        return Team(**team_data)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/teams/{team_id}/players", response_model=List[Player])
async def get_team_players(team_id: str):
    """Get all players bought by a specific team"""
    try:
        if _USE_POSTGRES and _pg:
            if not _pg.get_team(team_id):
                raise HTTPException(status_code=404, detail="Team not found")
            return [Player(**p) for p in _pg.list_players_for_team(team_id)]

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Check if team exists
        team_doc = db.collection('teams').document(team_id).get()
        if not team_doc.exists:
            raise HTTPException(status_code=404, detail="Team not found")
        
        # Get all sold players for this team
        sold_players = db.collection('players').where('sold_to_team_id', '==', team_id).where('status', '==', 'sold').stream()
        
        players = []
        for player_doc in sold_players:
            player_data = player_doc.to_dict()
            players.append(Player(**player_data))
        
        return players
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

# ============= PUBLIC TEAM STATISTICS ROUTES =============

import secrets
import hashlib
from datetime import timedelta

@api_router.get("/public/test")
async def test_public_endpoint():
    """Test endpoint to verify public routes are working"""
    return {
        "success": True,
        "message": "Public endpoints are working",
        "timestamp": datetime.now(timezone.utc).isoformat()
    }

@api_router.get("/public/debug/teams")
async def debug_list_teams():
    """Debug endpoint to list available teams"""
    try:
        if not db:
            return {"error": "Database not available"}
        
        teams = []
        team_docs = db.collection('teams').limit(10).stream()
        for doc in team_docs:
            team_data = doc.to_dict()
            teams.append({
                "id": doc.id,
                "name": team_data.get("name", "Unknown"),
                "event_id": team_data.get("event_id", "Unknown")
            })
        
        return {
            "teams": teams,
            "count": len(teams),
            "timestamp": datetime.now(timezone.utc).isoformat()
        }
    except Exception as e:
        return {"error": str(e)}

@api_router.get("/public/debug/team/{team_id}")
async def debug_team_access(team_id: str, token: str):
    """Debug endpoint to check team access and token validation"""
    try:
        # Check if team exists
        team_exists = False
        team_data = None
        if db:
            team_doc = db.collection('teams').document(team_id).get()
            team_exists = team_doc.exists
            if team_exists:
                team_data = team_doc.to_dict()
        
        # Check token validation
        token_valid = validate_public_token(token, team_id)
        
        # Try to decode demo token
        demo_token_info = None
        try:
            import base64
            decoded = base64.b64decode(token).decode('utf-8')
            demo_token_info = f"Decoded demo token: {decoded}"
        except Exception as e:
            demo_token_info = f"Not a demo token: {str(e)}"
        
        return {
            "team_id": team_id,
            "token_preview": token[:10] + "..." if len(token) > 10 else token,
            "team_exists": team_exists,
            "team_name": team_data.get("name") if team_data else None,
            "token_valid": token_valid,
            "demo_token_info": demo_token_info,
            "database_available": db is not None,
            "timestamp": datetime.now(timezone.utc).isoformat()
        }
    except Exception as e:
        return {
            "error": str(e),
            "team_id": team_id,
            "token_preview": token[:10] + "..." if len(token) > 10 else token
        }

@api_router.post("/teams/{team_id}/generate-public-link")
async def generate_public_team_link(team_id: str, current_user: dict = Depends(require_event_organizer)):
    """Generate a secure public link for team statistics"""
    try:
        if _USE_POSTGRES and _pg:
            team_data = _pg.get_team(team_id)
            if not team_data:
                raise HTTPException(status_code=404, detail="Team not found")
            if not await check_event_ownership(team_data['event_id'], current_user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You can only generate links for teams in events you created"
                )
            token = secrets.token_urlsafe(32)
            expires_at = datetime.now(timezone.utc) + timedelta(days=30)
            _pg.create_public_token({
                'token': token,
                'team_id': team_id,
                'expires_at': expires_at,
                'created_by': current_user['uid'],
            })
            public_url = f"https://your-auction-app.com/public/team/{team_id}/stats?token={token}"
            return {
                "success": True,
                "public_url": public_url,
                "token": token,
                "expires_at": expires_at.isoformat()
            }

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Check if team exists
        team_doc = db.collection('teams').document(team_id).get()
        if not team_doc.exists:
            raise HTTPException(status_code=404, detail="Team not found")
        
        team_data = team_doc.to_dict()
        
        # Check if user owns the event
        if not await check_event_ownership(team_data['event_id'], current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only generate links for teams in events you created"
            )
        
        # Generate secure token
        token = secrets.token_urlsafe(32)
        expires_at = datetime.now(timezone.utc) + timedelta(days=30)
        
        # Store token in database
        token_data = {
            'token': token,
            'team_id': team_id,
            'expires_at': expires_at,
            'created_at': datetime.now(timezone.utc),
            'created_by': current_user['uid']
        }
        
        # Store in Firestore
        db.collection('public_team_tokens').add(token_data)
        
        # Generate public URL (you'll need to replace with your actual domain)
        public_url = f"https://your-auction-app.com/public/team/{team_id}/stats?token={token}"
        
        return {
            "success": True,
            "public_url": public_url,
            "token": token,
            "expires_at": expires_at.isoformat()
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

def validate_public_token(token: str, team_id: str) -> bool:
    """Validate public access token"""
    try:
        logger.info(f"Validating token for team {team_id}: {token[:10]}...")

        # For demo/testing: accept base64 encoded tokens in format: teamId-timestamp
        try:
            import base64
            # Add padding if necessary for base64 decoding
            token_padded = token
            while len(token_padded) % 4:
                token_padded += '='
                
            decoded = base64.b64decode(token_padded).decode('utf-8')
            logger.info(f"Decoded token: {decoded}")
            if decoded.startswith(f"{team_id}-"):
                logger.info(f"Demo token validated for team {team_id}")
                return True
        except Exception as decode_error:
            logger.info(f"Token is not a demo token: {decode_error}")
            
        # Temporary: For development, accept any token that looks like a backend-generated token
        # This is for tokens generated by the backend API but not properly stored
        if len(token) > 20 and '-' in token and token.count('-') >= 2:
            logger.warning(f"Accepting backend-style token for development: {token[:10]}...")
            return True

        if _USE_POSTGRES and _pg:
            return _pg.validate_public_token(team_id, token)

        if not db:
            logger.warning("Database not available for token validation")
            return False
            
        # Query for valid token in database
        try:
            tokens = list(db.collection('public_team_tokens')\
                .where('token', '==', token)\
                .where('team_id', '==', team_id)\
                .where('expires_at', '>', datetime.now(timezone.utc))\
                .limit(1).stream())
            
            token_found = len(tokens) > 0
            logger.info(f"Database token validation for team {team_id}: {token_found}")
            return token_found
        except Exception as db_error:
            logger.error(f"Database query error: {db_error}")
            return False
            
    except Exception as e:
        logger.error(f"Token validation error: {e}")
        return False

@api_router.get("/public/team/{team_id}/stats")
async def get_public_team_stats(team_id: str, token: str):
    """Get public team statistics (no authentication required)"""
    try:
        logger.info(f"Public team stats request: team_id={team_id}, token={token[:10]}...")
        
        if not validate_public_token(token, team_id):
            logger.warning(f"Invalid token for team {team_id}: {token[:10]}...")
            raise HTTPException(status_code=403, detail="Invalid or expired token")

        if _USE_POSTGRES and _pg:
            team_data = _pg.get_team(team_id)
            if not team_data:
                raise HTTPException(status_code=404, detail="Team not found")
            event_data = _pg.get_event(team_data['event_id'])
            categories = _pg.list_categories(team_data['event_id'])
            return {
                'team': team_data,
                'event': event_data,
                'categories': categories
            }
        
        if not db:
            logger.error("Database not available")
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Get team data
        team_doc = db.collection('teams').document(team_id).get()
        if not team_doc.exists:
            raise HTTPException(status_code=404, detail="Team not found")
        
        team_data = team_doc.to_dict()
        team_data['id'] = team_doc.id
        
        # Calculate spent and remaining budget
        sold_players = db.collection('players')\
            .where('sold_to_team_id', '==', team_id)\
            .where('status', '==', 'sold').stream()
        
        total_spent = sum(player.to_dict().get('sold_price', 0) for player in sold_players)
        team_data['spent'] = total_spent
        team_data['remaining'] = team_data['budget'] - total_spent
        
        # Get event data
        event_doc = db.collection('events').document(team_data['event_id']).get()
        event_data = event_doc.to_dict() if event_doc.exists else None
        
        # Get categories for this event
        categories = []
        if event_data:
            category_docs = db.collection('categories')\
                .where('event_id', '==', team_data['event_id']).stream()
            categories = [{'id': doc.id, **doc.to_dict()} for doc in category_docs]
        
        return {
            'team': team_data,
            'event': event_data,
            'categories': categories
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/public/team/{team_id}/players")
async def get_public_team_players(team_id: str, token: str):
    """Get public team players (no authentication required)"""
    try:
        if not validate_public_token(token, team_id):
            raise HTTPException(status_code=403, detail="Invalid or expired token")

        if _USE_POSTGRES and _pg:
            return _pg.list_players_for_team(team_id)
        
        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Get all sold players for this team
        sold_players = db.collection('players')\
            .where('sold_to_team_id', '==', team_id)\
            .where('status', '==', 'sold').stream()
        
        players = []
        for player_doc in sold_players:
            player_data = player_doc.to_dict()
            player_data['id'] = player_doc.id
            players.append(player_data)
        
        return players
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/public/team/{team_id}/auction-state")
async def get_public_auction_state(team_id: str, token: str):
    """Get current auction state for public team view"""
    try:
        if not validate_public_token(token, team_id):
            raise HTTPException(status_code=403, detail="Invalid or expired token")

        if _USE_POSTGRES and _pg:
            team = _pg.get_team(team_id)
            current_auction = None
            if team:
                state = _pg.get_auction_state(team['event_id'])
                if state and state.get('current_player_id'):
                    player = _pg.get_player(state['current_player_id'])
                    if player:
                        current_auction = {
                            'id': player['id'],
                            'name': player.get('name'),
                            'current_bid': state.get('current_bid', 0),
                            'is_team_bidding': state.get('current_team_id') == team_id
                        }
            return {
                'current_player': current_auction,
                'auction_status': 'active' if current_auction else 'inactive',
                'last_updated': datetime.now(timezone.utc).isoformat()
            }
        
        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Get current auction state (simplified for demo)
        auction_states = db.collection('auction_state').limit(1).stream()
        current_auction = None
        
        for state_doc in auction_states:
            state_data = state_doc.to_dict()
            if state_data.get('current_player_id'):
                # Get current player details
                player_doc = db.collection('players').document(state_data['current_player_id']).get()
                if player_doc.exists:
                    player_data = player_doc.to_dict()
                    current_auction = {
                        'id': player_doc.id,
                        'name': player_data.get('name'),
                        'current_bid': state_data.get('current_bid', 0),
                        'is_team_bidding': state_data.get('current_bidder_team_id') == team_id
                    }
            break
        
        return {
            'current_player': current_auction,
            'auction_status': 'active' if current_auction else 'inactive',
            'last_updated': datetime.now(timezone.utc).isoformat()
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

# ============= PUBLIC LIVE BROADCAST (OBS / vMix) =============

def _resolve_broadcast_event_id(token: str) -> str:
    """Strict event broadcast token → event_id. No demo heuristics."""
    if not token or len(token) < 16:
        raise HTTPException(status_code=403, detail="Invalid or expired broadcast token")

    if _USE_POSTGRES and _pg:
        event_id = _pg.resolve_event_broadcast_token(token)
        if not event_id:
            raise HTTPException(status_code=403, detail="Invalid or expired broadcast token")
        return event_id

    if not db:
        raise HTTPException(status_code=503, detail="Database not available")

    docs = list(
        db.collection('public_event_broadcast_tokens')
        .where('token', '==', token)
        .where('revoked', '==', False)
        .limit(5)
        .stream()
    )
    now = datetime.now(timezone.utc)
    for doc in docs:
        data = doc.to_dict() or {}
        exp = data.get('expires_at')
        if exp is not None:
            if hasattr(exp, 'tzinfo') and exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            try:
                if exp < now:
                    continue
            except TypeError:
                # Firestore may store as string
                try:
                    from dateutil import parser as _dp
                    if _dp.isoparse(str(exp)) < now:
                        continue
                except Exception:
                    pass
        eid = data.get('event_id')
        if eid:
            return eid
    raise HTTPException(status_code=403, detail="Invalid or expired broadcast token")


def _public_sponsors_for_event(event_id: str) -> list:
    if _USE_POSTGRES and _pg:
        return _pg.list_sponsors(event_id)
    if not db:
        return []
    return [s.to_dict() for s in db.collection('sponsors').where('event_id', '==', event_id).stream()]


@api_router.post("/events/{event_id}/generate-broadcast-link")
async def generate_event_broadcast_link(
    event_id: str,
    current_user: dict = Depends(require_event_organizer),
):
    """Create an event-scoped public token for OBS/vMix live boards (organizer only)."""
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only generate broadcast links for events you created",
            )

        token = secrets.token_urlsafe(32)
        expires_at = datetime.now(timezone.utc) + timedelta(days=90)
        frontend = os.getenv('FRONTEND_URL', 'http://localhost:3000').rstrip('/')
        player_url = f"{frontend}/live/{token}/player"
        teams_url = f"{frontend}/live/{token}/teams"

        if _USE_POSTGRES and _pg:
            if not _pg.get_event(event_id):
                raise HTTPException(status_code=404, detail="Event not found")
            _pg.create_event_broadcast_token({
                'token': token,
                'event_id': event_id,
                'expires_at': expires_at,
                'created_by': current_user['uid'],
                'label': 'live-broadcast',
            })
        else:
            if not db:
                raise HTTPException(status_code=503, detail="Database not available")
            event_doc = db.collection('events').document(event_id).get()
            if not event_doc.exists:
                raise HTTPException(status_code=404, detail="Event not found")
            db.collection('public_event_broadcast_tokens').document(str(uuid.uuid4())).set({
                'token': token,
                'event_id': event_id,
                'expires_at': expires_at,
                'created_at': datetime.now(timezone.utc),
                'created_by': current_user['uid'],
                'label': 'live-broadcast',
                'revoked': False,
            })

        return {
            'success': True,
            'token': token,
            'expires_at': expires_at.isoformat(),
            'player_url': player_url,
            'teams_url': teams_url,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"generate_event_broadcast_link: {e}")
        raise HTTPException(status_code=400, detail=str(e))


@api_router.get("/public/live/{token}/player")
async def public_live_player_board(token: str):
    """Public read-only player card payload for broadcast (no auth)."""
    try:
        from app.public_live import public_player_payload

        event_id = _resolve_broadcast_event_id(token)

        if _USE_POSTGRES and _pg:
            event = _pg.get_event(event_id)
            if not event:
                raise HTTPException(status_code=404, detail="Event not found")
            auction = _pg.get_auction_state(event_id)
            _enrich_last_result_serial(auction, _pg.get_player)
            player = None
            category = None
            sold_team = None
            if auction and auction.get('current_player_id'):
                player = _pg.get_player(auction['current_player_id'])
            # Also surface just-sold player briefly if state cleared but last sold useful — stick to current only
            if player and player.get('category_id'):
                category = _pg.get_category(player['category_id'])
            if player and player.get('sold_to_team_id'):
                sold_team = _pg.get_team(player['sold_to_team_id'])
            # Logo of the team currently leading the bid, for the board
            current_team = None
            if auction and auction.get('current_team_id'):
                current_team = _pg.get_team(auction['current_team_id'])
            sponsors = _public_sponsors_for_event(event_id)
            return public_player_payload(
                event=event,
                auction=auction,
                player=player,
                category=category,
                sold_team=sold_team,
                sponsors=sponsors,
                current_team=current_team,
            )

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")

        event_doc = db.collection('events').document(event_id).get()
        if not event_doc.exists:
            raise HTTPException(status_code=404, detail="Event not found")
        event = {**event_doc.to_dict(), 'id': event_id}

        state_id = f"auction_{event_id}"
        state_doc = db.collection('auction_state').document(state_id).get()
        auction = state_doc.to_dict() if state_doc.exists else None
        if auction:
            auction['id'] = state_id

        def _firestore_player(player_id: str):
            pdoc = db.collection('players').document(player_id).get()
            return {**pdoc.to_dict(), 'id': pdoc.id} if pdoc.exists else None

        _enrich_last_result_serial(auction, _firestore_player)

        player = None
        category = None
        sold_team = None
        current_team = None
        if auction and auction.get('current_player_id'):
            pdoc = db.collection('players').document(auction['current_player_id']).get()
            if pdoc.exists:
                player = {**pdoc.to_dict(), 'id': pdoc.id}
                if player.get('category_id'):
                    cdoc = db.collection('categories').document(player['category_id']).get()
                    if cdoc.exists:
                        category = {**cdoc.to_dict(), 'id': cdoc.id}
                if player.get('sold_to_team_id'):
                    tdoc = db.collection('teams').document(player['sold_to_team_id']).get()
                    if tdoc.exists:
                        sold_team = {**tdoc.to_dict(), 'id': tdoc.id}
        if auction and auction.get('current_team_id'):
            tdoc = db.collection('teams').document(auction['current_team_id']).get()
            if tdoc.exists:
                current_team = {**tdoc.to_dict(), 'id': tdoc.id}

        sponsors = _public_sponsors_for_event(event_id)
        return public_player_payload(
            event=event,
            auction=auction,
            player=player,
            category=category,
            sold_team=sold_team,
            sponsors=sponsors,
            current_team=current_team,
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"public_live_player_board: {e}")
        raise HTTPException(status_code=400, detail="Failed to load live player board")


@api_router.get("/public/live/{token}/teams")
async def public_live_teams_board(token: str):
    """Public read-only multi-team scoreboard for broadcast (no auth)."""
    try:
        from app.public_live import public_teams_payload

        event_id = _resolve_broadcast_event_id(token)

        if _USE_POSTGRES and _pg:
            event = _pg.get_event(event_id)
            if not event:
                raise HTTPException(status_code=404, detail="Event not found")
            auction = _pg.get_auction_state(event_id)
            teams = _pg.list_teams(event_id)
            categories = _pg.list_categories(event_id)
            # All sold players for category progress
            sold_players = _pg.list_players_for_event(event_id, status='sold')
            sponsors = _public_sponsors_for_event(event_id)
            return public_teams_payload(
                event=event,
                auction=auction,
                teams=teams,
                categories=categories,
                sold_players=sold_players,
                sponsors=sponsors,
            )

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")

        event_doc = db.collection('events').document(event_id).get()
        if not event_doc.exists:
            raise HTTPException(status_code=404, detail="Event not found")
        event = {**event_doc.to_dict(), 'id': event_id}

        state_id = f"auction_{event_id}"
        state_doc = db.collection('auction_state').document(state_id).get()
        auction = state_doc.to_dict() if state_doc.exists else None

        teams = []
        for tdoc in db.collection('teams').where('event_id', '==', event_id).stream():
            td = tdoc.to_dict()
            td['id'] = tdoc.id
            teams.append(td)

        categories = []
        for cdoc in db.collection('categories').where('event_id', '==', event_id).stream():
            cd = cdoc.to_dict()
            cd['id'] = cdoc.id
            categories.append(cd)

        sold_players = []
        cat_ids = [c['id'] for c in categories]
        for cid in cat_ids:
            for pdoc in db.collection('players').where('category_id', '==', cid).where('status', '==', 'sold').stream():
                pd = pdoc.to_dict()
                pd['id'] = pdoc.id
                sold_players.append(pd)

        sponsors = _public_sponsors_for_event(event_id)
        return public_teams_payload(
            event=event,
            auction=auction,
            teams=teams,
            categories=categories,
            sold_players=sold_players,
            sponsors=sponsors,
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"public_live_teams_board: {e}")
        raise HTTPException(status_code=400, detail="Failed to load live teams board")


# ============= PLAYER ROUTES =============

@api_router.get("/auctions/{event_id}/registration-count")
async def get_registration_count(event_id: str):
    """Get the total registration count for an auction (public endpoint)
    Includes: pending registrations + players (which includes approved registrations + backend-added)
    """
    try:
        if _USE_POSTGRES and _pg:
            event_data = _pg.get_event(event_id)
            if not event_data:
                raise HTTPException(status_code=404, detail="Event not found")
            pending_count = _pg.count_pending_registrations(event_id)
            player_count = _pg.count_players_for_event(event_id)
            total_count = pending_count + player_count
            return {
                "count": total_count,
                "pending_registrations": pending_count,
                "player_count": player_count,
                "has_limit": event_data.get('has_registration_limit', False),
                "limit": event_data.get('registration_limit'),
                "slots_remaining": (event_data.get('registration_limit', 0) - total_count) if event_data.get('has_registration_limit') else None
            }

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Check if event exists
        event_doc = db.collection('events').document(event_id).get()
        if not event_doc.exists:
            raise HTTPException(status_code=404, detail="Event not found")
        
        event_data = event_doc.to_dict()
        
        # Count PENDING registrations only (approved ones are already in players collection)
        registrations = db.collection('player_registrations').where('event_id', '==', event_id).where('status', '==', 'pending_approval').stream()
        pending_count = len(list(registrations))
        
        # Count all players (includes approved registrations + backend-added players)
        # Players are linked through categories, so first get all category IDs for this event
        categories = db.collection('categories').where('event_id', '==', event_id).stream()
        category_ids = [cat.to_dict()['id'] for cat in categories]
        
        # Count players in all categories for this event
        player_count = 0
        for category_id in category_ids:
            players = db.collection('players').where('category_id', '==', category_id).stream()
            player_count += len(list(players))
        
        total_count = pending_count + player_count
        
        return {
            "count": total_count,
            "pending_registrations": pending_count,
            "player_count": player_count,
            "has_limit": event_data.get('has_registration_limit', False),
            "limit": event_data.get('registration_limit'),
            "slots_remaining": (event_data.get('registration_limit', 0) - total_count) if event_data.get('has_registration_limit') else None
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/auctions/{event_id}/register-player")
async def register_player_public(event_id: str, player_data: PublicPlayerRegistration):
    """Public endpoint for players to register for an auction"""
    try:
        if _USE_POSTGRES and _pg:
            event_data = _pg.get_event(event_id)
            if not event_data:
                raise HTTPException(status_code=404, detail="Event not found")
            payment_settings = event_data.get('payment_settings') or {}
            if event_data.get('has_registration_limit') and event_data.get('registration_limit'):
                registration_limit = event_data.get('registration_limit')
                pending_count = _pg.count_pending_registrations(event_id)
                player_count = _pg.count_players_for_event(event_id)
                if pending_count + player_count >= registration_limit:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Registration limit reached. Maximum {registration_limit} registrations allowed."
                    )
            # Server-side enforcement of the event's registration form
            # config (required fields + conditions). The public form checks
            # these client-side, but the API must not trust that.
            form_errors = validate_registration_payload(event_data, player_data.model_dump())
            if form_errors:
                raise HTTPException(status_code=400, detail=form_errors[0])
            if player_data.voucher_code and not payment_settings.get('collect_payment'):
                raise HTTPException(status_code=400, detail="Voucher codes can only be used for events that collect a registration fee")
            if payment_settings.get('collect_payment'):
                # Category pricing (issue #57): the fee for THIS
                # registration is the category price for the picked
                # category + phone — not the base fee.
                category_fee, is_member, category = _resolve_category_fee(
                    event_data, player_data.registration_category,
                    player_data.contact_number, require_category=True)
                category_name = category['name'] if category else None
                # Free category price (member / flat price of ₹0): no
                # Cashfree order and no voucher to consume — register
                # directly, like a free event. Checked before the voucher
                # branch so a code is never burned on a ₹0 fee.
                if category_fee == 0 and not player_data.payment_order_id:
                    registration_id = str(uuid.uuid4())
                    registration_doc = {
                        'id': registration_id,
                        'event_id': event_id,
                        'status': 'pending_approval',
                        'payment_order_id': None,
                        **player_data.model_dump(exclude={'payment_order_id', 'voucher_code'}),
                        'voucher_code': None,
                        'amount_paid': 0,
                        'discount_amount': 0,
                        'original_amount': 0,
                        'registration_category': category_name,
                        'is_member': is_member,
                    }
                    if registration_doc.get('stats') and hasattr(registration_doc['stats'], 'model_dump'):
                        registration_doc['stats'] = registration_doc['stats'].model_dump()
                    _pg.create_registration(registration_doc)
                    return {
                        "message": "Registration submitted successfully! The organizer will review and approve your registration.",
                        "registration_id": registration_id
                    }
                # Full-voucher path: no Cashfree order. Re-validate the code
                # server-side, then atomically consume one use + create the
                # registration + a zero-amount VOUCHER payment row.
                if player_data.voucher_code and not player_data.payment_order_id:
                    voucher, amount_due, discount = _validate_voucher_for_redemption(
                        event_id, player_data.voucher_code, category_fee)
                    if amount_due > 0:
                        raise HTTPException(
                            status_code=400,
                            detail="This voucher does not cover the full fee — please complete payment first")
                    if player_data.contact_number:
                        existing = _find_payment_for_customer(event_id, player_data.contact_number)
                        if existing and existing.get('status') in ('PAID', 'SUCCESS', 'VOUCHER'):
                            raise HTTPException(
                                status_code=400,
                                detail="This number is already registered for this event.")
                    registration_id = str(uuid.uuid4())
                    voucher_order_id = f"voucher_{event_id[:8]}_{str(uuid.uuid4())[:8]}"
                    registration_doc = {
                        'id': registration_id,
                        'event_id': event_id,
                        'status': 'pending_approval',
                        'payment_order_id': voucher_order_id,
                        **player_data.model_dump(exclude={'payment_order_id', 'voucher_code'}),
                        'voucher_code': normalize_code(player_data.voucher_code),
                        'amount_paid': 0,
                        'discount_amount': discount,
                        'original_amount': category_fee,
                        'registration_category': category_name,
                        'is_member': is_member,
                    }
                    if registration_doc.get('stats') and hasattr(registration_doc['stats'], 'model_dump'):
                        registration_doc['stats'] = registration_doc['stats'].model_dump()
                    payment_doc = {
                        'order_id': voucher_order_id,
                        'event_id': event_id,
                        'customer_name': player_data.name,
                        'customer_email': player_data.email,
                        'customer_phone': _normalize_in_phone(player_data.contact_number) if player_data.contact_number else None,
                        'amount': 0,
                        'currency': 'INR',
                        'status': 'VOUCHER',
                        'voucher_code': normalize_code(player_data.voucher_code),
                        'original_amount': category_fee,
                        'discount_amount': discount,
                        'registration_category': category_name,
                        'is_member': is_member,
                    }
                    try:
                        _pg.consume_voucher_and_create_registration(
                            voucher['id'], registration_doc, payment_doc)
                    except ValueError as e:
                        raise HTTPException(status_code=400, detail=_voucher_error_detail(str(e)) if str(e) in ('not_found', 'wrong_event', 'inactive', 'expired', 'fully_used') else str(e))
                    return {
                        "message": "Registration submitted successfully! The organizer will review and approve your registration.",
                        "registration_id": registration_id
                    }
                if not player_data.payment_order_id:
                    raise HTTPException(status_code=400, detail="Payment is required for registration")
                payment_data = _pg.get_payment(player_data.payment_order_id)
                if not payment_data:
                    raise HTTPException(status_code=400, detail="Invalid payment order")
                if payment_data.get('status') not in ['PAID', 'SUCCESS']:
                    raise HTTPException(status_code=400, detail="Payment not completed")
                if payment_data.get('event_id') != event_id:
                    raise HTTPException(status_code=400, detail="Payment order mismatch")
                if payment_data.get('registration_completed'):
                    raise HTTPException(status_code=400, detail="Payment already used for registration")
            registration_id = str(uuid.uuid4())
            registration_doc = {
                'id': registration_id,
                'event_id': event_id,
                'status': 'pending_approval',
                'payment_order_id': player_data.payment_order_id,
                **player_data.model_dump(exclude={'payment_order_id'})
            }
            if registration_doc.get('stats') and hasattr(registration_doc['stats'], 'model_dump'):
                registration_doc['stats'] = registration_doc['stats'].model_dump()
            # Paid path: copy the voucher / charged amounts from the payment
            # order (server truth) onto the registration.
            if payment_settings.get('collect_payment') and player_data.payment_order_id:
                payment_data = _pg.get_payment(player_data.payment_order_id)
                if payment_data:
                    registration_doc['voucher_code'] = payment_data.get('voucher_code')
                    registration_doc['amount_paid'] = payment_data.get('amount')
                    registration_doc['discount_amount'] = payment_data.get('discount_amount')
                    registration_doc['original_amount'] = payment_data.get('original_amount')
                    # Category + member flag from the payment order (server
                    # truth), overwriting the client-sent category id in
                    # the payload with the stored category name.
                    registration_doc['registration_category'] = payment_data.get('registration_category')
                    registration_doc['is_member'] = payment_data.get('is_member')
            _pg.create_registration(registration_doc)
            return {
                "message": "Registration submitted successfully! The organizer will review and approve your registration.",
                "registration_id": registration_id
            }

        if not db:
            raise HTTPException(status_code=500, detail="Database not available")
        
        # Check if event exists
        event_doc = db.collection('events').document(event_id).get()
        if not event_doc.exists:
            raise HTTPException(status_code=404, detail="Event not found")
        
        event_data = event_doc.to_dict()
        payment_settings = event_data.get('payment_settings', {})

        # Server-side enforcement of the event's registration form config
        # (required fields + conditions) — see the Postgres branch above.
        form_errors = validate_registration_payload(event_data, player_data.model_dump())
        if form_errors:
            raise HTTPException(status_code=400, detail=form_errors[0])
        if player_data.voucher_code and not payment_settings.get('collect_payment'):
            raise HTTPException(status_code=400, detail="Voucher codes can only be used for events that collect a registration fee")

        if event_data.get('has_registration_limit') and event_data.get('registration_limit'):
            registration_limit = event_data.get('registration_limit')
            
            # Count PENDING registrations only (approved ones are already in players collection)
            registrations = db.collection('player_registrations').where('event_id', '==', event_id).where('status', '==', 'pending_approval').stream()
            pending_count = len(list(registrations))
            
            # Count players added through backend (linked through categories)
            categories = db.collection('categories').where('event_id', '==', event_id).stream()
            category_ids = [cat.to_dict()['id'] for cat in categories]
            
            player_count = 0
            for category_id in category_ids:
                players = db.collection('players').where('category_id', '==', category_id).stream()
                player_count += len(list(players))
            
            total_count = pending_count + player_count
            
            if total_count >= registration_limit:
                raise HTTPException(
                    status_code=400, 
                    detail=f"Registration limit reached. Maximum {registration_limit} registrations allowed."
                )
        
        # Check if payment is required
        if payment_settings.get('collect_payment'):
            # Category pricing (issue #57): the fee for THIS registration
            # is the category price for the picked category + phone —
            # not the base fee.
            category_fee, is_member, category = _resolve_category_fee(
                event_data, player_data.registration_category,
                player_data.contact_number, require_category=True)
            category_name = category['name'] if category else None
            # Free category price (member / flat price of ₹0): no Cashfree
            # order and no voucher to consume — register directly, like a
            # free event. Checked before the voucher branch so a code is
            # never burned on a ₹0 fee.
            if category_fee == 0 and not player_data.payment_order_id:
                registration_id = str(uuid.uuid4())
                registration_doc = {
                    'id': registration_id,
                    'event_id': event_id,
                    'status': 'pending_approval',
                    'registered_at': datetime.now(timezone.utc).isoformat(),
                    'payment_order_id': None,
                    **player_data.model_dump(exclude={'payment_order_id', 'voucher_code'}),
                    'voucher_code': None,
                    'amount_paid': 0,
                    'discount_amount': 0,
                    'original_amount': 0,
                    'registration_category': category_name,
                    'is_member': is_member,
                }
                db.collection('player_registrations').document(registration_id).set(registration_doc)
                return {
                    "message": "Registration submitted successfully! The organizer will review and approve your registration.",
                    "registration_id": registration_id
                }
            # Full-voucher path: no Cashfree order. Re-validate the code
            # server-side, then atomically consume one use + create the
            # registration + a zero-amount VOUCHER payment row.
            if player_data.voucher_code and not player_data.payment_order_id:
                voucher, amount_due, discount = _validate_voucher_for_redemption(
                    event_id, player_data.voucher_code, category_fee)
                if amount_due > 0:
                    raise HTTPException(
                        status_code=400,
                        detail="This voucher does not cover the full fee — please complete payment first")
                if player_data.contact_number:
                    existing = _find_payment_for_customer(event_id, player_data.contact_number)
                    if existing and existing.get('status') in ('PAID', 'SUCCESS', 'VOUCHER'):
                        raise HTTPException(
                            status_code=400,
                            detail="This number is already registered for this event.")
                registration_id = str(uuid.uuid4())
                voucher_order_id = f"voucher_{event_id[:8]}_{str(uuid.uuid4())[:8]}"
                registration_doc = {
                    'id': registration_id,
                    'event_id': event_id,
                    'status': 'pending_approval',
                    'registered_at': datetime.now(timezone.utc).isoformat(),
                    'payment_order_id': voucher_order_id,
                    **player_data.model_dump(exclude={'payment_order_id', 'voucher_code'}),
                    'voucher_code': normalize_code(player_data.voucher_code),
                    'amount_paid': 0,
                    'discount_amount': discount,
                    'original_amount': category_fee,
                    'registration_category': category_name,
                    'is_member': is_member,
                }
                payment_doc = {
                    'order_id': voucher_order_id,
                    'event_id': event_id,
                    'customer_name': player_data.name,
                    'customer_email': player_data.email,
                    'customer_phone': _normalize_in_phone(player_data.contact_number) if player_data.contact_number else None,
                    'amount': 0,
                    'currency': 'INR',
                    'status': 'VOUCHER',
                    'voucher_code': normalize_code(player_data.voucher_code),
                    'original_amount': category_fee,
                    'discount_amount': discount,
                    'registration_category': category_name,
                    'is_member': is_member,
                    'registration_completed': True,
                    'registration_id': registration_id,
                    'created_at': datetime.now(timezone.utc).isoformat(),
                }
                voucher_ref = db.collection('vouchers').document(voucher['id'])
                registration_ref = db.collection('player_registrations').document(registration_id)
                payment_ref = db.collection('payment_orders').document(voucher_order_id)
                transaction = db.transaction()

                @firestore.transactional
                def _redeem_full_voucher(transaction):
                    snap = _txn_snapshot(transaction, voucher_ref)
                    if snap is None or not snap.exists:
                        raise ValueError('not_found')
                    valid, reason = validate_voucher(snap.to_dict(), event_id)
                    if not valid:
                        raise ValueError(reason)
                    transaction.update(voucher_ref, {'used_count': firestore.Increment(1)})
                    transaction.set(registration_ref, registration_doc)
                    transaction.set(payment_ref, payment_doc)

                try:
                    _redeem_full_voucher(transaction)
                except ValueError as e:
                    raise HTTPException(status_code=400, detail=_voucher_error_detail(str(e)))
                return {
                    "message": "Registration submitted successfully! The organizer will review and approve your registration.",
                    "registration_id": registration_id
                }
            if not player_data.payment_order_id:
                raise HTTPException(status_code=400, detail="Payment is required for registration")
            
            # Verify payment was successful
            payment_doc = db.collection('payment_orders').document(player_data.payment_order_id).get()
            if not payment_doc.exists:
                raise HTTPException(status_code=400, detail="Invalid payment order")
            
            payment_data = payment_doc.to_dict()
            if payment_data.get('status') not in ['PAID', 'SUCCESS']:
                raise HTTPException(status_code=400, detail="Payment not completed")
            
            if payment_data.get('event_id') != event_id:
                raise HTTPException(status_code=400, detail="Payment order mismatch")
            
            # Check if payment was already used
            if payment_data.get('registration_completed'):
                raise HTTPException(status_code=400, detail="Payment already used for registration")
        
        # Create player registration document
        registration_id = str(uuid.uuid4())
        registration_doc = {
            'id': registration_id,
            'event_id': event_id,
            'status': 'pending_approval',
            'registered_at': datetime.now(timezone.utc).isoformat(),
            'payment_order_id': player_data.payment_order_id,
            **player_data.model_dump(exclude={'payment_order_id'})
        }
        # Paid path: copy the voucher / charged amounts from the payment
        # order (server truth) onto the registration.
        if payment_settings.get('collect_payment') and player_data.payment_order_id:
            _paid = db.collection('payment_orders').document(player_data.payment_order_id).get().to_dict()
            if _paid:
                registration_doc['voucher_code'] = _paid.get('voucher_code')
                registration_doc['amount_paid'] = _paid.get('amount')
                registration_doc['discount_amount'] = _paid.get('discount_amount')
                registration_doc['original_amount'] = _paid.get('original_amount')
                # Category + member flag from the payment order (server
                # truth), overwriting the client-sent category id in the
                # payload with the stored category name.
                registration_doc['registration_category'] = _paid.get('registration_category')
                registration_doc['is_member'] = _paid.get('is_member')
        
        # Store in a separate collection for pending registrations
        db.collection('player_registrations').document(registration_id).set(registration_doc)
        
        # Mark payment as used if payment was made
        if player_data.payment_order_id:
            db.collection('payment_orders').document(player_data.payment_order_id).update({
                'registration_completed': True,
                'registration_id': registration_id
            })
        
        return {
            "message": "Registration submitted successfully! The organizer will review and approve your registration.",
            "registration_id": registration_id
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Registration error: {str(e)}")
        # A document-size failure means the photo (stored as a base64
        # data URI when the Cloudinary upload failed) pushed the
        # registration over Firestore's 1 MiB document limit. Surface
        # the same friendly message instead of the raw backend error.
        if is_document_size_error(e):
            raise HTTPException(status_code=400, detail=PHOTO_TOO_LARGE_MESSAGE)
        raise HTTPException(status_code=400, detail=str(e))

# ============= VOUCHER ROUTES (issue #40) =============

@api_router.post("/auctions/{event_id}/vouchers/validate", response_model=VoucherValidateResponse)
async def validate_voucher_code(event_id: str, payload: VoucherValidateRequest, request: Request):
    """Public preview: is this code usable for this event, and what would
    still be payable? Read-only — never consumes a use. Rate-limited per
    IP, and failures always return the same generic message so codes
    cannot be enumerated (no 'expired' vs 'unknown' distinction)."""
    client_ip = request.client.host if request.client else "unknown"
    if _preview_rate_limited(client_ip):
        raise HTTPException(status_code=429, detail="Too many voucher attempts. Please try again later.")
    event_data = _load_event_dict(event_id)
    if not event_data:
        raise HTTPException(status_code=404, detail="Event not found")
    fee = int((event_data.get('payment_settings') or {}).get('registration_fee') or 0)
    voucher = _load_voucher_by_code(event_id, payload.code)
    valid, _reason = validate_voucher(voucher, event_id)
    if not valid:
        return VoucherValidateResponse(valid=False, amount_due=fee, message="Invalid voucher code")
    amount_due = compute_amount_due(fee, voucher['type'], voucher.get('value'))
    return VoucherValidateResponse(
        valid=True,
        type=voucher['type'],
        value=voucher.get('value'),
        amount_due=amount_due,
        discount_amount=discount_amount(fee, voucher['type'], voucher.get('value')),
        message="Voucher applied",
    )


@api_router.post("/auctions/{event_id}/fee-quote", response_model=FeeQuoteResponse)
async def quote_registration_fee(event_id: str, payload: FeeQuoteRequest, request: Request):
    """Public preview (issue #57): what would this registration cost for
    this category + phone (+ voucher)? Read-only — never consumes a
    voucher use or creates anything. Rate-limited per IP like the
    voucher preview, and returns only the fee — never member details —
    so phone numbers cannot be enumerated."""
    client_ip = request.client.host if request.client else "unknown"
    if _preview_rate_limited(client_ip):
        raise HTTPException(status_code=429, detail="Too many attempts. Please try again later.")
    event_data = _load_event_dict(event_id)
    if not event_data:
        raise HTTPException(status_code=404, detail="Event not found")
    fee, member, category = _resolve_category_fee(
        event_data, payload.category_id, payload.phone)
    amount_due, discount = fee, 0
    voucher_valid, v_type, v_value = False, None, None
    message = "Member price applied" if member else ""
    if payload.voucher_code:
        voucher = _load_voucher_by_code(event_id, payload.voucher_code)
        valid, _reason = validate_voucher(voucher, event_id)
        if valid:
            voucher_valid, v_type, v_value = True, voucher['type'], voucher.get('value')
            amount_due = compute_amount_due(fee, voucher['type'], voucher.get('value'))
            discount = discount_amount(fee, voucher['type'], voucher.get('value'))
            message = "Voucher applied"
        else:
            message = "Invalid voucher code"
    return FeeQuoteResponse(
        fee=fee,
        amount_due=amount_due,
        discount_amount=discount,
        is_member=member,
        category_id=category['id'] if category else None,
        category_name=category['name'] if category else None,
        voucher_valid=voucher_valid,
        voucher_type=v_type,
        voucher_value=v_value,
        message=message,
    )


@api_router.get("/auctions/{event_id}/vouchers")
async def list_event_vouchers(event_id: str, current_user: dict = Depends(require_event_access)):
    """List voucher codes + usage for an event (organizer only)."""
    if _USE_POSTGRES and _pg:
        return [_voucher_to_response(v) for v in _pg.list_vouchers(event_id)]
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")
    docs = db.collection('vouchers').where('event_id', '==', event_id).stream()
    vouchers = [_voucher_to_response(d.to_dict()) for d in docs]
    vouchers.sort(key=lambda v: v.get('created_at') or '', reverse=True)
    return vouchers


@api_router.post("/auctions/{event_id}/vouchers", status_code=201)
async def create_event_voucher(event_id: str, voucher_data: VoucherCreate, current_user: dict = Depends(require_event_access)):
    """Create one voucher code for an event (organizer only). The server
    generates an 8-char Crockford code unless the organizer supplies a
    custom one (4-20 chars A-Z 0-9 + '-'). 409 on a code clash per event."""
    event_data = _load_event_dict(event_id)
    if not event_data:
        raise HTTPException(status_code=404, detail="Event not found")
    error = validate_voucher_definition(voucher_data.type, voucher_data.value, voucher_data.max_uses)
    if error:
        raise HTTPException(status_code=400, detail=error)
    if voucher_data.code:
        code = normalize_code(voucher_data.code)
        if not is_valid_custom_code(code):
            raise HTTPException(status_code=400, detail="Code must be 4-20 characters, letters, digits and '-' only")
    else:
        code = None  # generated below, retrying on clash
    expires_at = voucher_data.expires_at.isoformat() if voucher_data.expires_at else None
    voucher_id = str(uuid.uuid4())
    base = {
        'id': voucher_id,
        'event_id': event_id,
        'type': voucher_data.type,
        'value': voucher_data.value if voucher_data.type != 'full' else None,
        'max_uses': voucher_data.max_uses,
        'used_count': 0,
        'active': True,
        'expires_at': expires_at,
        'created_by': current_user.get('uid'),
        'created_at': datetime.now(timezone.utc).isoformat(),
        'label': voucher_data.label,
    }
    if code:
        if _load_voucher_by_code(event_id, code):
            raise HTTPException(status_code=409, detail="Voucher code already exists for this event")
        if _USE_POSTGRES and _pg:
            try:
                return _voucher_to_response(_pg.create_voucher({**base, 'code': code}))
            except ValueError as e:
                raise HTTPException(status_code=409, detail=str(e))
        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        db.collection('vouchers').document(voucher_id).set({**base, 'code': code})
        return _voucher_to_response({**base, 'code': code})
    # Generated code: retry a few times on the (unlikely) clash.
    for _ in range(10):
        code = generate_code()
        if _load_voucher_by_code(event_id, code):
            continue
        if _USE_POSTGRES and _pg:
            try:
                return _voucher_to_response(_pg.create_voucher({**base, 'code': code}))
            except ValueError:
                continue
        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        db.collection('vouchers').document(voucher_id).set({**base, 'code': code})
        return _voucher_to_response({**base, 'code': code})
    raise HTTPException(status_code=500, detail="Could not generate a unique voucher code")


@api_router.patch("/auctions/{event_id}/vouchers/{voucher_id}")
async def update_event_voucher(event_id: str, voucher_id: str, patch: VoucherUpdate, current_user: dict = Depends(require_event_access)):
    """Edit a voucher (organizer only): toggle active, edit max_uses /
    expires_at / label. type/value may NEVER change after the first use
    (400) — rewriting them would rewrite redemption history."""
    voucher = _load_voucher_by_id(event_id, voucher_id)
    if not voucher:
        raise HTTPException(status_code=404, detail="Voucher not found")
    used_count = voucher.get('used_count') or 0
    if used_count > 0 and (patch.type is not None or patch.value is not None):
        raise HTTPException(status_code=400, detail="Voucher type and value cannot be changed after first use")
    if patch.type is not None and patch.type != voucher.get('type'):
        effective_value = patch.value  # new type: value comes from the patch (None = no value)
    else:
        effective_value = patch.value if patch.value is not None else voucher.get('value')
    effective_type = patch.type if patch.type is not None else voucher.get('type')
    effective_max_uses = patch.max_uses if patch.max_uses is not None else voucher.get('max_uses')
    error = validate_voucher_definition(effective_type, effective_value, effective_max_uses)
    if error:
        raise HTTPException(status_code=400, detail=error)
    if effective_max_uses is not None and effective_max_uses < used_count:
        raise HTTPException(status_code=400, detail="max_uses cannot be below the number of uses already made")
    updates: dict = {}
    if patch.active is not None:
        updates['active'] = patch.active
    if patch.max_uses is not None:
        updates['max_uses'] = patch.max_uses
    if patch.expires_at is not None:
        updates['expires_at'] = patch.expires_at.isoformat()
    if patch.label is not None:
        updates['label'] = patch.label
    if patch.type is not None:
        updates['type'] = patch.type
        updates['value'] = effective_value
    elif patch.value is not None:
        updates['value'] = patch.value
    if not updates:
        return _voucher_to_response(voucher)
    if _USE_POSTGRES and _pg:
        return _voucher_to_response(_pg.update_voucher(voucher_id, updates))
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")
    db.collection('vouchers').document(voucher_id).update(updates)
    return _voucher_to_response({**voucher, **updates})


@api_router.delete("/auctions/{event_id}/vouchers/{voucher_id}")
async def delete_event_voucher(event_id: str, voucher_id: str, current_user: dict = Depends(require_event_access)):
    """Delete a voucher (organizer only) — only while it has never been
    used, so redemptions keep their audit trail. Deactivate instead."""
    voucher = _load_voucher_by_id(event_id, voucher_id)
    if not voucher:
        raise HTTPException(status_code=404, detail="Voucher not found")
    if (voucher.get('used_count') or 0) > 0:
        raise HTTPException(status_code=400, detail="Voucher has already been used — deactivate it instead of deleting")
    if _USE_POSTGRES and _pg:
        _pg.delete_voucher(voucher_id)
    elif db:
        db.collection('vouchers').document(voucher_id).delete()
    else:
        raise HTTPException(status_code=503, detail="Database not available")
    return {"message": "Voucher deleted"}


# ============= ORGANIZER MEMBER LIST (issue #57) =============
# One list per organizer (their events' created_by uid), shared across
# all their events. Upload replaces the whole list. The list itself is
# never served to the public — only the member count goes to the
# organizer's own settings screen.

@api_router.post("/auctions/{event_id}/members/upload")
async def upload_organizer_members(
    event_id: str,
    file: UploadFile = File(...),
    current_user: dict = Depends(require_event_access),
):
    """Replace the organizer's member list from an Excel sheet.

    Columns: name + phone (any of phone/mobile/contact_number, plus
    "mobile number"/"phone number" and no./telephone/cell variants) +
    any other columns, kept as details. The header row is DETECTED, not
    assumed to be row 1: real sheets often carry a title row above the
    headers (e.g. row 1 "Table 1", row 2 the headers) — the first ~10
    rows are scanned for one containing a phone-like header, and the
    rows below it are the data. A row needs a usable phone number; bad
    rows are reported with their real sheet row numbers, not silently
    dropped, and never fail the whole upload. Re-upload replaces —
    there is no merge, so a stale sheet cannot leave ghost members
    behind.
    """
    import io

    import pandas as pd

    event_data = _load_event_dict(event_id)
    if not event_data:
        raise HTTPException(status_code=404, detail="Event not found")
    organizer_id = _organizer_id_for_event(event_data)
    if not organizer_id:
        raise HTTPException(status_code=400, detail="Event has no organizer")
    if not (file.filename or "").lower().endswith((".xlsx", ".xls")):
        raise HTTPException(
            status_code=400, detail="File must be an Excel file (.xlsx or .xls)")
    try:
        contents = await file.read()
        # Read once without headers to find the header row, then again
        # with it — assuming header=0 turns a title row into the
        # headers and every data row fails with "no usable phone".
        raw_df = pd.read_excel(io.BytesIO(contents), header=None)
        raw_rows = [
            [None if (isinstance(v, float) and v != v) else v for v in row]
            for row in raw_df.values.tolist()
        ]
        header_idx = detect_member_header_row(raw_rows)
        if header_idx is None:
            header_idx = 0
        df = pd.read_excel(io.BytesIO(contents), header=header_idx)
    except Exception:
        raise HTTPException(
            status_code=400, detail="Could not read this Excel file")
    rows = df.to_dict(orient="records")
    members, errors = parse_member_rows(rows, header_row=header_idx + 1)
    if _USE_POSTGRES and _pg:
        result = _pg.replace_organizer_members(organizer_id, members)
    elif db:
        now = datetime.now(timezone.utc).isoformat()
        existing = list(db.collection('organizer_members').where(
            'organizer_id', '==', organizer_id).stream())
        for i in range(0, len(existing), 400):
            batch = db.batch()
            for d in existing[i:i + 400]:
                batch.delete(d.reference)
            batch.commit()
        for i in range(0, len(members), 400):
            batch = db.batch()
            for m in members[i:i + 400]:
                ref = db.collection('organizer_members').document(
                    f"{organizer_id}_{m['phone']}")
                batch.set(ref, {
                    'id': ref.id,
                    'organizer_id': organizer_id,
                    'phone_normalized': m['phone'],
                    'name': m.get('name'),
                    'details': m.get('details'),
                    'created_at': now,
                    'updated_at': now,
                })
            batch.commit()
        result = {"count": len(members), "updated_at": now}
    else:
        raise HTTPException(status_code=503, detail="Database not available")
    return {
        "imported": len(members),
        "skipped": len(errors),
        "errors": errors[:20],
        "total": result.get("count"),
        "updated_at": result.get("updated_at"),
    }


@api_router.post("/auctions/{event_id}/members")
async def add_organizer_member(
    event_id: str,
    payload: dict,
    current_user: dict = Depends(require_event_access),
):
    """Add one member (name + phone) to the organizer's list.

    Appends — unlike the Excel upload, which replaces the whole list.
    A phone already on the list just gets its name updated, so the
    same number can never appear twice. The phone is normalised to
    10 digits, the same as the Excel import and member matching.
    """
    event_data = _load_event_dict(event_id)
    if not event_data:
        raise HTTPException(status_code=404, detail="Event not found")
    organizer_id = _organizer_id_for_event(event_data)
    if not organizer_id:
        raise HTTPException(status_code=400, detail="Event has no organizer")
    name = (payload.get("name") or "").strip()
    phone = normalize_phone_number(payload.get("phone"))
    if not name:
        raise HTTPException(status_code=400, detail="Name is required")
    if not phone:
        raise HTTPException(
            status_code=400, detail="Enter a valid 10-digit mobile number")
    if _USE_POSTGRES and _pg:
        return _pg.add_organizer_member(organizer_id, phone, name)
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")
    now = datetime.now(timezone.utc).isoformat()
    ref = db.collection('organizer_members').document(f"{organizer_id}_{phone}")
    existing = ref.get()
    added = not existing.exists
    doc = {
        'id': ref.id,
        'organizer_id': organizer_id,
        'phone_normalized': phone,
        'name': name,
        'updated_at': now,
    }
    if not existing.exists:
        doc['details'] = None
        doc['created_at'] = now
    ref.set(doc, merge=True)
    docs = list(db.collection('organizer_members').where(
        'organizer_id', '==', organizer_id).stream())
    updated = max(
        (d.to_dict().get('updated_at') or '' for d in docs), default='')
    return {"added": added, "count": len(docs), "updated_at": updated or None}


@api_router.get("/auctions/{event_id}/members")
async def get_organizer_members(
    event_id: str, current_user: dict = Depends(require_event_access)
):
    """Member-list size for the organizer's own settings screen. The
    list itself is never returned."""
    event_data = _load_event_dict(event_id)
    if not event_data:
        raise HTTPException(status_code=404, detail="Event not found")
    organizer_id = _organizer_id_for_event(event_data)
    if _USE_POSTGRES and _pg:
        return _pg.count_organizer_members(organizer_id)
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")
    docs = list(db.collection('organizer_members').where(
        'organizer_id', '==', organizer_id).stream())
    updated = max(
        (d.to_dict().get('updated_at') or '' for d in docs), default='')
    return {"count": len(docs), "updated_at": updated or None}


@api_router.get("/auctions/{event_id}/members/list")
async def list_organizer_members(
    event_id: str, current_user: dict = Depends(require_event_access)
):
    """Full member list for the manage page (name + phone + dates)."""
    event_data = _load_event_dict(event_id)
    if not event_data:
        raise HTTPException(status_code=404, detail="Event not found")
    organizer_id = _organizer_id_for_event(event_data)
    if not organizer_id:
        raise HTTPException(status_code=400, detail="Event has no organizer")
    if _USE_POSTGRES and _pg:
        members = _pg.list_organizer_members(organizer_id)
        return {
            "members": members,
            "count": len(members),
            "updated_at": max(
                (m.get("updated_at") or "" for m in members), default="") or None,
        }
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")
    members = []
    for d in db.collection('organizer_members').where(
            'organizer_id', '==', organizer_id).stream():
        m = d.to_dict()
        m['id'] = d.id
        members.append(m)
    members.sort(key=lambda m: (
        (m.get('name') or '').lower(), m.get('phone_normalized') or ''))
    return {
        "members": members,
        "count": len(members),
        "updated_at": max(
            (m.get('updated_at') or '' for m in members), default='') or None,
    }


@api_router.patch("/auctions/{event_id}/members/{phone}")
async def update_organizer_member(
    event_id: str,
    phone: str,
    payload: dict,
    current_user: dict = Depends(require_event_access),
):
    """Edit one member's name and/or mobile number."""
    event_data = _load_event_dict(event_id)
    if not event_data:
        raise HTTPException(status_code=404, detail="Event not found")
    organizer_id = _organizer_id_for_event(event_data)
    if not organizer_id:
        raise HTTPException(status_code=400, detail="Event has no organizer")
    old_phone = normalize_phone_number(phone)
    if not old_phone:
        raise HTTPException(status_code=404, detail="Member not found")
    name = (payload.get("name") or "").strip()
    new_phone = normalize_phone_number(payload.get("phone")) or old_phone
    if not name:
        raise HTTPException(status_code=400, detail="Name is required")
    if not new_phone:
        raise HTTPException(
            status_code=400, detail="Enter a valid 10-digit mobile number")
    if _USE_POSTGRES and _pg:
        try:
            updated = _pg.update_organizer_member(
                organizer_id, old_phone, name, new_phone)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        if not updated:
            raise HTTPException(status_code=404, detail="Member not found")
        return updated
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")
    old_ref = db.collection('organizer_members').document(
        f"{organizer_id}_{old_phone}")
    existing = old_ref.get()
    if not existing.exists:
        raise HTTPException(status_code=404, detail="Member not found")
    if new_phone != old_phone:
        clash = db.collection('organizer_members').document(
            f"{organizer_id}_{new_phone}").get()
        if clash.exists:
            raise HTTPException(
                status_code=400,
                detail="That mobile number is already in your list")
    now = datetime.now(timezone.utc).isoformat()
    data = existing.to_dict()
    data['name'] = name
    data['phone_normalized'] = new_phone
    data['updated_at'] = now
    if new_phone != old_phone:
        # The doc id embeds the phone, so a number change moves the record.
        new_ref = db.collection('organizer_members').document(
            f"{organizer_id}_{new_phone}")
        data['id'] = new_ref.id
        new_ref.set(data)
        old_ref.delete()
    else:
        old_ref.set(data, merge=True)
    return data


@api_router.delete("/auctions/{event_id}/members/{phone}")
async def delete_organizer_member(
    event_id: str,
    phone: str,
    current_user: dict = Depends(require_event_access),
):
    """Remove one member from the organizer's list."""
    event_data = _load_event_dict(event_id)
    if not event_data:
        raise HTTPException(status_code=404, detail="Event not found")
    organizer_id = _organizer_id_for_event(event_data)
    if not organizer_id:
        raise HTTPException(status_code=400, detail="Event has no organizer")
    phone_normalized = normalize_phone_number(phone)
    if not phone_normalized:
        raise HTTPException(status_code=404, detail="Member not found")
    if _USE_POSTGRES and _pg:
        return _pg.delete_organizer_member(organizer_id, phone_normalized)
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")
    ref = db.collection('organizer_members').document(
        f"{organizer_id}_{phone_normalized}")
    ref.delete()
    docs = list(db.collection('organizer_members').where(
        'organizer_id', '==', organizer_id).stream())
    updated = max(
        (d.to_dict().get('updated_at') or '' for d in docs), default='')
    return {"count": len(docs), "updated_at": updated or None}


@api_router.delete("/auctions/{event_id}/members")
async def delete_organizer_members(
    event_id: str, current_user: dict = Depends(require_event_access)
):
    """Clear the organizer's whole member list."""
    event_data = _load_event_dict(event_id)
    if not event_data:
        raise HTTPException(status_code=404, detail="Event not found")
    organizer_id = _organizer_id_for_event(event_data)
    if _USE_POSTGRES and _pg:
        return _pg.clear_organizer_members(organizer_id)
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")
    existing = list(db.collection('organizer_members').where(
        'organizer_id', '==', organizer_id).stream())
    for i in range(0, len(existing), 400):
        batch = db.batch()
        for d in existing[i:i + 400]:
            batch.delete(d.reference)
        batch.commit()
    return {"count": 0, "updated_at": None}


@api_router.get("/auctions/{event_id}/registrations")
async def get_auction_registrations(event_id: str, current_user: dict = Depends(require_event_organizer)):
    """Get all player registrations for an auction - only auction owner can view"""
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only view registrations for events you created"
            )

        if _USE_POSTGRES and _pg:
            return _pg.list_registrations(event_id)

        if not db:
            return []
        
        registrations = db.collection('player_registrations').where('event_id', '==', event_id).stream()
        return [reg.to_dict() for reg in registrations]
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@api_router.post("/auctions/{event_id}/registrations/migrate-photos")
async def migrate_registration_photos(
    event_id: str, current_user: dict = Depends(require_event_organizer)
):
    """
    Upload every registration photo / ID proof that is still a base64 data URI
    to Cloudinary and replace it with the Cloudinary URL, so the Excel export
    shows a real, clickable photo URL instead of
    'Photo attached (data URI, not exported)'. Only the event's organizer can
    run it. Idempotent: photos that already have a URL are skipped, so
    re-running after a partial run (e.g. a timeout) resumes safely.
    """
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only migrate photos for events you created",
            )

        if _USE_POSTGRES and _pg:
            registrations = _pg.list_registrations(event_id)
        elif db:
            registrations = [
                {**reg.to_dict(), 'id': reg.id}
                for reg in db.collection('player_registrations').where('event_id', '==', event_id).stream()
            ]
        else:
            return {"migrated_photos": 0, "migrated_id_proofs": 0, "failed": 0, "skipped": 0, "errors": []}

        migrated_photos = 0
        migrated_id_proofs = 0
        failed = 0
        skipped = 0
        errors = []

        for reg in registrations:
            reg_id = reg.get('id')
            if not reg_id:
                continue
            updates = {}
            name = reg.get('name') or reg_id

            photo = reg.get('photo_url') or ''
            if isinstance(photo, str) and photo.startswith('data:'):
                url = upload_data_uri_to_cloudinary(photo, folder='auction_players')
                if url:
                    updates['photo_url'] = url
                    migrated_photos += 1
                else:
                    failed += 1
                    errors.append(f'{name}: photo upload failed')
            elif photo:
                skipped += 1

            id_proof = reg.get('identity_proof_url') or ''
            if isinstance(id_proof, str) and id_proof.startswith('data:'):
                url = upload_data_uri_to_cloudinary(id_proof, folder='auction_id_proofs')
                if url:
                    updates['identity_proof_url'] = url
                    migrated_id_proofs += 1
                else:
                    failed += 1
                    errors.append(f'{name}: ID proof upload failed')
            elif id_proof:
                skipped += 1

            if updates:
                try:
                    if _USE_POSTGRES and _pg:
                        _pg.update_registration(reg_id, updates)
                    elif db:
                        db.collection('player_registrations').document(reg_id).update(updates)
                except Exception as e:
                    failed += 1
                    errors.append(f'{name}: save failed ({e})')
                    if 'photo_url' in updates:
                        migrated_photos -= 1
                    if 'identity_proof_url' in updates:
                        migrated_id_proofs -= 1

        return {
            "migrated_photos": migrated_photos,
            "migrated_id_proofs": migrated_id_proofs,
            "failed": failed,
            "skipped": skipped,
            "errors": errors,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


def _event_serial_start(event: Optional[dict]) -> int:
    """First serial number for an event (issue #91); 1 when unset."""
    start = (event or {}).get("serial_starting_number")
    try:
        return int(start) if start else 1
    except (TypeError, ValueError):
        return 1


def _firestore_event_players(event_id: str) -> list[dict]:
    """Players of an event in Firestore: docs carrying event_id plus
    docs linked only via the event's categories (older approvals store
    category_id only). Deduped by id. Single-field queries only, so no
    composite index is needed."""
    by_id: dict[str, dict] = {}
    for doc in (
        db.collection("players").where("event_id", "==", event_id).stream()
    ):
        by_id[doc.id] = {**(doc.to_dict() or {}), "id": doc.id}
    cat_ids = [
        c.id
        for c in db.collection("categories")
        .where("event_id", "==", event_id)
        .stream()
    ]
    for cid in cat_ids:
        for doc in (
            db.collection("players").where("category_id", "==", cid).stream()
        ):
            by_id.setdefault(doc.id, {**(doc.to_dict() or {}), "id": doc.id})
    return list(by_id.values())


def _next_serial_number_firestore(event_id: str) -> int:
    """Next stored serial for the event (issue #91): one past the
    highest already assigned, never below the event's starting number."""
    event: Optional[dict] = None
    try:
        event_doc = db.collection("events").document(event_id).get()
        if event_doc.exists:
            event = event_doc.to_dict() or {}
    except Exception as e:
        logger.warning("serial start lookup failed (firestore): %s", e)
    start = _event_serial_start(event)
    serials = [
        p.get("serial_number")
        for p in _firestore_event_players(event_id)
        if isinstance(p.get("serial_number"), int)
    ]
    return max(start, max(serials) + 1) if serials else start


def _alloc_serials_firestore(
    event_id: str, count: int = 1, minimum: Optional[int] = None
) -> int:
    """Atomically reserve ``count`` serial numbers for the event
    (Firestore) and return the first one.

    A per-event counter (``last_serial_number`` on the event doc) is
    read-and-incremented inside a Firestore transaction, so parallel
    approvals serialize instead of all reading the same max and handing
    out the same number. When the counter does not exist yet (events
    created before this change), it is seeded from the highest serial
    already assigned. ``minimum`` forces the block to start no lower
    than a known floor (the backfill passes the max it just scanned).
    The numbering rule is unchanged: next = max(start, highest + 1).
    """
    event_ref = db.collection("events").document(event_id)
    transaction = db.transaction()

    @firestore.transactional
    def _alloc(transaction):
        snap = _txn_snapshot(transaction, event_ref)
        data = snap.to_dict() if snap is not None and snap.exists else {}
        last = (data or {}).get("last_serial_number")
        if isinstance(last, int):
            first = last + 1
        else:
            first = _next_serial_number_firestore(event_id)
        if minimum is not None:
            first = max(first, minimum)
        transaction.set(
            event_ref, {"last_serial_number": first + count - 1}, merge=True
        )
        return first

    return _alloc(transaction)


def _allocate_serial_firestore(event_id: str) -> int:
    """Atomically allocate one serial number for the event (Firestore)."""
    return _alloc_serials_firestore(event_id, 1)


@api_router.post("/registrations/{registration_id}/approve")
async def approve_player_registration(registration_id: str, approval_data: ApprovalRequest, current_user: dict = Depends(require_event_organizer)):
    """Approve a player registration and convert to actual player - only event owner can approve"""
    try:
        if _USE_POSTGRES and _pg:
            reg_data = _pg.get_registration(registration_id)
            if not reg_data:
                raise HTTPException(status_code=404, detail="Registration not found")
            if not await check_event_ownership(reg_data['event_id'], current_user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You can only approve registrations for events you created"
                )
            try:
                result = _pg.approve_registration_atomic(
                    registration_id,
                    category_id=approval_data.category_id,
                    base_price=approval_data.base_price,
                )
            except ValueError as ve:
                raise HTTPException(status_code=400, detail=str(ve))
            return {
                "message": "Player registration approved successfully",
                "player_id": result["player_id"],
                "serial_number": result.get("serial_number"),
            }

        if not db:
            raise HTTPException(status_code=500, detail="Database not available")
        
        # Get registration
        reg_doc = db.collection('player_registrations').document(registration_id).get()
        if not reg_doc.exists:
            raise HTTPException(status_code=404, detail="Registration not found")
        
        reg_data = reg_doc.to_dict()
        
        # Check if user owns the event this registration belongs to
        if not await check_event_ownership(reg_data['event_id'], current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only approve registrations for events you created"
            )
        
        # Create actual player. Stored serial (issue #91): the next
        # number for the event, starting from its serial_starting_number.
        # Allocated transactionally (per-event counter), so parallel
        # bulk approvals can no longer hand out the same number.
        # The player doc also carries event_id (bulk upload already does);
        # older approval docs stored category_id only.
        event_id = reg_data['event_id']
        serial_number = _allocate_serial_firestore(event_id)
        player_id = str(uuid.uuid4())
        extra = dict(reg_data.get('extra_fields') or {})
        if reg_data.get('email') and 'email' not in extra:
            extra['email'] = reg_data.get('email')
        player_doc = {
            'id': player_id,
            'event_id': event_id,
            'name': reg_data['name'],
            'category_id': approval_data.category_id,
            'base_price': approval_data.base_price,
            'serial_number': serial_number,
            'age': reg_data.get('age'),
            'position': reg_data.get('position'),
            'specialty': reg_data.get('specialty'),
            'previous_team': reg_data.get('previous_team'),
            'cricheroes_link': reg_data.get('cricheroes_link'),
            'contact_number': reg_data.get('contact_number'),
            'district': reg_data.get('district'),
            'identity_proof_url': reg_data.get('identity_proof_url'),
            'stats': reg_data.get('stats'),
            'status': PlayerStatus.AVAILABLE.value,
            'photo_url': reg_data.get('photo_url'),
            'current_price': None,
            'sold_to_team_id': None,
            'sold_price': None,
            'extra_fields': extra or None,
        }
        
        # Add player to players collection
        db.collection('players').document(player_id).set(player_doc)
        
        # Update registration status
        db.collection('player_registrations').document(registration_id).update({
            'status': 'approved',
            'approved_at': datetime.now(timezone.utc).isoformat(),
            'player_id': player_id
        })
        
        return {
            "message": "Player registration approved successfully",
            "player_id": player_id,
            "serial_number": serial_number,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/registrations/{registration_id}/reject")
async def reject_player_registration(registration_id: str, current_user: dict = Depends(require_event_organizer)):
    """Reject a player registration"""
    try:
        if _USE_POSTGRES and _pg:
            reg_data = _pg.get_registration(registration_id)
            if not reg_data:
                raise HTTPException(status_code=404, detail="Registration not found")
            if not await check_event_ownership(reg_data['event_id'], current_user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You can only reject registrations for events you created"
                )
            _pg.update_registration(registration_id, {
                'status': 'rejected',
            })
            return {"message": "Player registration rejected"}

        if not db:
            raise HTTPException(status_code=500, detail="Database not available")
        
        # Get registration
        reg_doc = db.collection('player_registrations').document(registration_id).get()
        if not reg_doc.exists:
            raise HTTPException(status_code=404, detail="Registration not found")
        
        reg_data = reg_doc.to_dict()
        
        # Check if user owns the event this registration belongs to
        if not await check_event_ownership(reg_data['event_id'], current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only reject registrations for events you created"
            )
        
        # Update registration status
        db.collection('player_registrations').document(registration_id).update({
            'status': 'rejected',
            'rejected_at': datetime.now(timezone.utc).isoformat()
        })
        
        return {"message": "Player registration rejected"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

def _backfill_serial_numbers_firestore(event_id: str) -> dict[str, int]:
    """Firestore half of the backfill (issue #91). See
    backfill_serial_numbers for the contract: players that already have
    a unique serial keep it; unnumbered players get the next numbers in
    approval order; players that SHARE a serial are duplicates — the one
    approved first keeps the number and the rest are renumbered,
    continuing after the highest serial in the event. Idempotent."""
    event_doc = db.collection("events").document(event_id).get()
    if not event_doc.exists:
        raise ValueError("Event not found")
    start = _event_serial_start(event_doc.to_dict() or {})

    players = _firestore_event_players(event_id)
    numbered = [p for p in players if isinstance(p.get("serial_number"), int)]
    unnumbered = [p for p in players if not isinstance(p.get("serial_number"), int)]
    # Duplicates: same serial on more than one player.
    by_serial: dict[int, list] = {}
    for p in numbered:
        by_serial.setdefault(p["serial_number"], []).append(p)
    duplicates = [
        p for group in by_serial.values() if len(group) > 1 for p in group
    ]
    if not unnumbered and not duplicates:
        return {
            "assigned": 0,
            "repaired": 0,
            "already_numbered": len(numbered),
            "total_players": len(players),
        }

    # Approval order: the approved registration's approved_at.
    # Single-field query (event_id) + Python filter, so no composite
    # index is needed.
    approved_at: dict[str, Optional[datetime]] = {}
    for reg in (
        db.collection("player_registrations")
        .where("event_id", "==", event_id)
        .stream()
    ):
        data = reg.to_dict() or {}
        if data.get("status") == "approved" and data.get("player_id"):
            raw = data.get("approved_at")
            parsed: Optional[datetime] = None
            if isinstance(raw, datetime):
                parsed = raw
            elif isinstance(raw, str) and raw.strip():
                try:
                    parsed = datetime.fromisoformat(
                        raw.strip().replace("Z", "+00:00")
                    )
                except ValueError:
                    parsed = None
            if parsed is not None and parsed.tzinfo is None:
                # Treat a naive timestamp as UTC so the sort below
                # never compares naive with aware datetimes.
                parsed = parsed.replace(tzinfo=timezone.utc)
            approved_at[data["player_id"]] = parsed

    far_future = datetime.max.replace(tzinfo=timezone.utc)

    def _order(p):
        return (approved_at.get(p["id"]) or far_future, p["id"])

    # Keepers: the first of each serial in approval order.
    keepers: set[str] = set()
    for group in by_serial.values():
        keepers.add(sorted(group, key=_order)[0]["id"])
    to_number = [p for p in duplicates if p["id"] not in keepers] + unnumbered
    to_number.sort(key=_order)
    # Reserve the block atomically (per-event counter) so a concurrent
    # approval cannot take the same numbers. The floor is the highest
    # serial just scanned, so the block never collides with a number
    # already on a player even if the counter lags behind.
    top = max((p["serial_number"] for p in numbered), default=None)
    floor = max(start, top + 1) if top is not None else start
    nxt = _alloc_serials_firestore(event_id, len(to_number), minimum=floor)
    for p in to_number:
        db.collection("players").document(p["id"]).update(
            {"serial_number": nxt}
        )
        nxt += 1
    repaired = len(to_number) - len(unnumbered)
    return {
        "assigned": len(to_number),
        "repaired": repaired,
        "already_numbered": len(numbered) - repaired,
        "total_players": len(players),
    }


@api_router.post("/events/{event_id}/backfill-serial-numbers")
async def backfill_serial_numbers(event_id: str, current_user: dict = Depends(require_event_organizer)):
    """Assign stored serials to already-approved players (issue #91)
    and repair duplicate serials.

    Only the event's organiser can run it. Players that already have a
    unique serial keep it; unnumbered players get the next numbers in
    approval order (registration approved_at, then id for players with
    no registration). Players that share a serial are duplicates: the
    one approved first keeps the number and the rest are renumbered,
    continuing after the highest serial in the event. Idempotent:
    re-running assigns only players that are still unnumbered or
    duplicated.
    """
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only backfill serial numbers for events you created",
            )

        if _USE_POSTGRES and _pg:
            return _pg.backfill_serial_numbers(event_id)

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")

        try:
            return _backfill_serial_numbers_firestore(event_id)
        except ValueError as ve:
            raise HTTPException(status_code=404, detail=str(ve))
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@api_router.post("/players", response_model=Player)
async def create_player(player_data: PlayerCreate, current_user: dict = Depends(require_event_organizer)):
    """Create a new player - only event owner can create"""
    try:
        if _USE_POSTGRES and _pg:
            category_data = _pg.get_category(player_data.category_id)
            if not category_data:
                raise HTTPException(status_code=404, detail="Category not found")
            if not await check_event_ownership(category_data['event_id'], current_user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You can only create players for events you created"
                )
            player_id = str(uuid.uuid4())
            player_doc = {
                'id': player_id,
                'name': player_data.name,
                'category_id': player_data.category_id,
                'event_id': category_data['event_id'],
                'base_price': player_data.base_price,
                'current_price': None,
                'photo_url': player_data.photo_url,
                'age': player_data.age,
                'position': player_data.position,
                'specialty': player_data.specialty,
                'stats': player_data.stats.model_dump() if player_data.stats else None,
                'status': PlayerStatus.AVAILABLE.value,
                'sold_to_team_id': None,
                'sold_price': None,
                'previous_team': player_data.previous_team,
                'cricheroes_link': player_data.cricheroes_link,
                'contact_number': player_data.contact_number,
                'district': player_data.district,
                'identity_proof_url': player_data.identity_proof_url,
                'is_priority': player_data.is_priority,
                'extra_fields': player_data.extra_fields,
            }
            return Player(**_pg.create_player(player_doc))

        # Get category to check event ownership
        category_doc = db.collection('categories').document(player_data.category_id).get()
        if not category_doc.exists:
            raise HTTPException(status_code=404, detail="Category not found")
        
        category_data = category_doc.to_dict()
        
        # Check if user owns the event this player's category belongs to
        if not await check_event_ownership(category_data['event_id'], current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only create players for events you created"
            )
        player_id = str(uuid.uuid4())
        player_doc = {
            'id': player_id,
            'event_id': category_data['event_id'],
            'name': player_data.name,
            'category_id': player_data.category_id,
            'base_price': player_data.base_price,
            # Stored serial (issue #91): next number for the event,
            # allocated transactionally so concurrent creates cannot
            # hand out the same number.
            'serial_number': _allocate_serial_firestore(
                category_data['event_id']
            ),
            'current_price': None,
            'photo_url': player_data.photo_url,
            'age': player_data.age,
            'position': player_data.position,
            'specialty': player_data.specialty,
            'stats': player_data.stats.model_dump() if player_data.stats else None,
            'status': PlayerStatus.AVAILABLE.value,
            'sold_to_team_id': None,
            'sold_price': None,
            'previous_team': player_data.previous_team,
            'cricheroes_link': player_data.cricheroes_link,
            'contact_number': player_data.contact_number,
            'district': player_data.district,
            'identity_proof_url': player_data.identity_proof_url,
            'is_priority': player_data.is_priority,
            'extra_fields': player_data.extra_fields,
        }
        
        if db:
            db.collection('players').document(player_id).set(player_doc)
        
        return Player(**player_doc)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/auctions/{event_id}/bulk-upload-players")
async def bulk_upload_players(
    event_id: str,
    file: UploadFile = File(...),
    current_user: dict = Depends(require_event_organizer)
):
    """
    Bulk upload players from Excel file.
    
    Excel columns expected:
    - name (required)
    - phone (required)
    - email (required) 
    - position (required)
    - specialty (required)
    - photo_url (optional) - Can be Google Drive link
    - category_id (optional) - Will use default if not provided
    - base_price (optional) - Will use category base price if not provided
    - age (optional)
    - previous_team (optional)
    - stats.matches, stats.runs, stats.wickets, stats.goals, stats.assists (optional)
    """
    import pandas as pd
    import re
    import io
    
    try:
        # Check event ownership
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only upload players to events you created"
            )
        
        # Validate file type
        if not file.filename.endswith(('.xlsx', '.xls')):
            raise HTTPException(
                status_code=400,
                detail="File must be an Excel file (.xlsx or .xls)"
            )
        
        # Read Excel file
        contents = await file.read()
        df = pd.read_excel(io.BytesIO(contents))
        
        # Validate required columns
        required_columns = ['name', 'phone', 'email', 'position', 'specialty']
        missing_columns = [col for col in required_columns if col not in df.columns]
        if missing_columns:
            raise HTTPException(
                status_code=400,
                detail=f"Missing required columns: {', '.join(missing_columns)}"
            )
        
        # Get event categories
        categories = []
        if _USE_POSTGRES and _pg:
            categories = [dict(c) for c in _pg.list_categories(event_id)]
        elif db:
            categories_query = db.collection('categories').where('event_id', '==', event_id).stream()
            categories = [{'id': cat.id, **cat.to_dict()} for cat in categories_query]
        
        if not categories:
            raise HTTPException(
                status_code=400,
                detail="No categories found for this event. Please create categories first."
            )
        
        # Use first category as default
        default_category = categories[0]
        
        # Process each row
        created_players = []
        errors = []

        # Stored serials (issue #91): Firestore rows take the next
        # numbers in sheet order; Postgres assigns inside create_player.
        # The whole block is reserved atomically (per-event counter), so
        # a concurrent approval or upload cannot take the same numbers.
        # Rows that fail validation leave gaps — serials must be unique,
        # not contiguous.
        next_serial = None
        if db and not (_USE_POSTGRES and _pg) and len(df) > 0:
            next_serial = _alloc_serials_firestore(event_id, len(df))

        for index, row in df.iterrows():
            try:
                # Get category_id and base_price
                category_id = row.get('category_id', default_category['id'])
                if pd.isna(category_id):
                    category_id = default_category['id']
                
                # Find the category to get base price
                selected_category = next((c for c in categories if c['id'] == category_id), default_category)
                base_price = row.get('base_price', selected_category.get('base_price', 1000))
                if pd.isna(base_price):
                    base_price = selected_category.get('base_price', 1000)
                
                # Handle photo URL - upload to Cloudinary if it's a Google Drive link
                photo_url = None
                if pd.notna(row.get('photo_url')):
                    original_url = str(row['photo_url']).strip()
                    if 'drive.google.com' in original_url or 'googleusercontent.com' in original_url:
                        # Upload Google Drive image to Cloudinary
                        logger.info(f"Uploading image to Cloudinary for player: {row['name']}")
                        photo_url = upload_google_drive_image_to_cloudinary(original_url)
                        if not photo_url:
                            logger.warning(f"Failed to upload image for {row['name']}, will use original URL")
                            # Fall back to original Google Drive URL
                            photo_url = original_url
                    else:
                        # Direct URL, use as is
                        photo_url = original_url
                
                # Create player document
                player_id = str(uuid.uuid4())
                player_doc = {
                    'id': player_id,
                    'event_id': event_id,
                    'name': str(row['name']).strip(),
                    'category_id': str(category_id).strip(),
                    'base_price': int(base_price),
                    'current_price': None,
                    'photo_url': photo_url,
                    'position': str(row['position']).strip() if pd.notna(row.get('position')) else None,
                    'specialty': str(row['specialty']).strip() if pd.notna(row.get('specialty')) else None,
                    'age': int(row['age']) if pd.notna(row.get('age')) else None,
                    'previous_team': str(row['previous_team']).strip() if pd.notna(row.get('previous_team')) else None,
                    'status': PlayerStatus.AVAILABLE.value,
                    'sold_to_team_id': None,
                    'sold_price': None,
                    'phone': str(row['phone']).strip() if pd.notna(row.get('phone')) else None,
                    'email': str(row['email']).strip().lower() if pd.notna(row.get('email')) else None,
                }
                
                # Handle stats if present
                stats = {}
                stat_fields = ['matches', 'runs', 'wickets', 'goals', 'assists']
                for stat in stat_fields:
                    if stat in df.columns and pd.notna(row.get(stat)):
                        try:
                            stats[stat] = int(float(row[stat]))
                        except (ValueError, TypeError):
                            pass
                
                if stats:
                    player_doc['stats'] = stats
                else:
                    player_doc['stats'] = None

                # Stored serial (issue #91) for the Firestore path.
                if next_serial is not None:
                    player_doc['serial_number'] = next_serial
                    next_serial += 1

                # Save to active backend
                if _USE_POSTGRES and _pg:
                    _pg.create_player(player_doc)
                elif db:
                    db.collection('players').document(player_id).set(player_doc)
                
                created_players.append({
                    'id': player_id,
                    'name': player_doc['name'],
                    'category_id': player_doc['category_id']
                })
                
            except Exception as e:
                errors.append({
                    'row': index + 2,  # +2 because Excel rows start at 1 and have header
                    'name': row.get('name', 'Unknown'),
                    'error': str(e)
                })
        
        return {
            'success': True,
            'created_count': len(created_players),
            'error_count': len(errors),
            'created_players': created_players,
            'errors': errors,
            'message': f"Successfully created {len(created_players)} players. {len(errors)} errors encountered."
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Bulk upload error: {str(e)}")
        raise HTTPException(status_code=400, detail=f"Bulk upload failed: {str(e)}")

@api_router.get("/players/category/{category_id}", response_model=List[Player])
async def get_category_players(category_id: str):
    """Get players by category"""
    try:
        if _USE_POSTGRES and _pg:
            result = []
            for player_data in _pg.list_players_for_category(category_id):
                player_data = dict(player_data)
                if player_data.get('stats'):
                    player_data['stats'] = PlayerStats(**player_data['stats'])
                if player_data.get('status'):
                    player_data['status'] = player_data['status'].lower()
                result.append(Player(**player_data))
            return result

        if not db:
            return []
        
        players = db.collection('players').where('category_id', '==', category_id).stream()
        result = []
        for player in players:
            player_data = player.to_dict()
            if player_data.get('stats'):
                player_data['stats'] = PlayerStats(**player_data['stats'])
            
            # Normalize status to lowercase for compatibility
            if player_data.get('status'):
                player_data['status'] = player_data['status'].lower()
            
            result.append(Player(**player_data))
        return result
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/players/{player_id}", response_model=Player)
async def get_player(player_id: str):
    """Get player by ID"""
    try:
        if _USE_POSTGRES and _pg:
            player = _pg.get_player(player_id)
            if not player:
                raise HTTPException(status_code=404, detail="Player not found")
            data = dict(player)
            if data.get('stats'):
                data['stats'] = PlayerStats(**data['stats'])
            if data.get('status'):
                data['status'] = data['status'].lower()
            return Player(**data)
        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        player_doc = db.collection('players').document(player_id).get()
        if not player_doc.exists:
            raise HTTPException(status_code=404, detail="Player not found")
        
        player_data = player_doc.to_dict()
        if player_data.get('stats'):
            player_data['stats'] = PlayerStats(**player_data['stats'])
        
        # Normalize status to lowercase for compatibility
        if player_data.get('status'):
            player_data['status'] = player_data['status'].lower()
        
        return Player(**player_data)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/auctions/{event_id}/players", response_model=List[Player])
async def get_auction_players(
    event_id: str, 
    limit: Optional[int] = None, 
    offset: Optional[int] = 0,
    status: Optional[str] = None
):
    """Get all players for an auction with optional pagination and filtering.

    status may be a single value or comma-separated list (e.g. available,on_hold).
    """
    try:
        if _USE_POSTGRES and _pg:
            players = _pg.list_players_for_event(event_id, status=status)
            # apply offset/limit
            if offset:
                players = players[offset:]
            if limit is not None:
                players = players[:limit]
            result = []
            for player_data in players:
                player_data = dict(player_data)
                if player_data.get('stats'):
                    player_data['stats'] = PlayerStats(**player_data['stats'])
                if player_data.get('status'):
                    player_data['status'] = player_data['status'].lower()
                result.append(Player(**player_data))
            return result
        if not db:
            return []
        
        # Get all categories for this event
        categories = db.collection('categories').where('event_id', '==', event_id).stream()
        category_ids = [cat.id for cat in categories]
        
        if not category_ids:
            return []

        status_set = None
        if status:
            status_set = {s.strip().lower() for s in str(status).split(",") if s.strip()}
        
        # Get all players for these categories with pagination
        result = []
        total_fetched = 0
        
        for category_id in category_ids:
            # Firestore equality filter only for single status; multi-status filtered in Python
            query = db.collection('players').where('category_id', '==', category_id)
            if status_set and len(status_set) == 1:
                query = query.where('status', '==', next(iter(status_set)))
            
            players = query.stream()
            
            for player in players:
                player_data = player.to_dict()
                # Normalize status to lowercase for compatibility
                if player_data.get('status'):
                    player_data['status'] = player_data['status'].lower()
                if status_set and player_data.get('status') not in status_set:
                    continue

                # Skip if we haven't reached offset yet
                if total_fetched < offset:
                    total_fetched += 1
                    continue
                
                # Stop if we've reached the limit
                if limit and len(result) >= limit:
                    break
                
                if player_data.get('stats'):
                    player_data['stats'] = PlayerStats(**player_data['stats'])
                
                result.append(Player(**player_data))
                total_fetched += 1
            
            # Break outer loop if we've reached limit
            if limit and len(result) >= limit:
                break
        
        return result
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.put("/players/{player_id}", response_model=Player)
async def update_player(player_id: str, player_data: PlayerCreate, current_user: dict = Depends(require_event_organizer)):
    """Update a player"""
    try:
        if _USE_POSTGRES and _pg:
            if not _pg.get_player(player_id):
                raise HTTPException(status_code=404, detail="Player not found")
            category_data = _pg.get_category(player_data.category_id)
            if not category_data:
                raise HTTPException(status_code=404, detail="Category not found")
            if not await check_event_ownership(category_data['event_id'], current_user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You can only update players for events you created"
                )
            updated_data = {
                'name': player_data.name,
                'category_id': player_data.category_id,
                'event_id': category_data['event_id'],
                'base_price': player_data.base_price,
                'photo_url': player_data.photo_url,
                'age': player_data.age,
                'position': player_data.position,
                'specialty': player_data.specialty,
                'stats': player_data.stats.model_dump() if player_data.stats else None,
                'previous_team': player_data.previous_team,
                'cricheroes_link': player_data.cricheroes_link,
                'contact_number': player_data.contact_number,
                'district': player_data.district,
                'identity_proof_url': player_data.identity_proof_url,
                'is_priority': player_data.is_priority,
                'extra_fields': player_data.extra_fields,
            }
            player_data_updated = _pg.update_player(player_id, updated_data)
            if player_data_updated.get('stats'):
                player_data_updated['stats'] = PlayerStats(**player_data_updated['stats'])
            if player_data_updated.get('status'):
                player_data_updated['status'] = player_data_updated['status'].lower()
            return Player(**player_data_updated)

        if not db:
            raise HTTPException(status_code=500, detail="Database not available")
        
        # Check if player exists
        player_doc = db.collection('players').document(player_id).get()
        if not player_doc.exists:
            raise HTTPException(status_code=404, detail="Player not found")
        
        player_existing = player_doc.to_dict()
        
        # Get category to check event ownership
        category_doc = db.collection('categories').document(player_data.category_id).get()
        if not category_doc.exists:
            raise HTTPException(status_code=404, detail="Category not found")
        
        category_data = category_doc.to_dict()
        
        # Check if user owns the event
        if not await check_event_ownership(category_data['event_id'], current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only update players for events you created"
            )
        
        # Update player data
        updated_data = {
            'name': player_data.name,
            'category_id': player_data.category_id,
            'base_price': player_data.base_price,
            'photo_url': player_data.photo_url,
            'age': player_data.age,
            'position': player_data.position,
            'specialty': player_data.specialty,
            'stats': player_data.stats.model_dump() if player_data.stats else None,
            'previous_team': player_data.previous_team,
            'cricheroes_link': player_data.cricheroes_link,
            'contact_number': player_data.contact_number,
            'district': player_data.district,
            'identity_proof_url': player_data.identity_proof_url,
            'is_priority': player_data.is_priority,
            'extra_fields': player_data.extra_fields,
        }
        
        db.collection('players').document(player_id).update(updated_data)
        
        # Get updated player
        updated_doc = db.collection('players').document(player_id).get()
        player_data_updated = updated_doc.to_dict()
        if player_data_updated.get('stats'):
            player_data_updated['stats'] = PlayerStats(**player_data_updated['stats'])
        
        # Normalize status to lowercase for compatibility
        if player_data_updated.get('status'):
            player_data_updated['status'] = player_data_updated['status'].lower()
        
        return Player(**player_data_updated)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.delete("/players/{player_id}")
async def delete_player(player_id: str, current_user: dict = Depends(require_event_organizer)):
    """Delete a player"""
    try:
        if _USE_POSTGRES and _pg:
            player_data = _pg.get_player(player_id)
            if not player_data:
                raise HTTPException(status_code=404, detail="Player not found")
            category_data = _pg.get_category(player_data['category_id'])
            if not category_data:
                raise HTTPException(status_code=404, detail="Category not found")
            if not await check_event_ownership(category_data['event_id'], current_user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You can only delete players for events you created"
                )
            _pg.delete_player(player_id)
            return {"message": "Player deleted successfully"}

        if not db:
            raise HTTPException(status_code=500, detail="Database not available")
        
        # Check if player exists
        player_doc = db.collection('players').document(player_id).get()
        if not player_doc.exists:
            raise HTTPException(status_code=404, detail="Player not found")
        
        player_data = player_doc.to_dict()
        
        # Get category to check event ownership
        category_doc = db.collection('categories').document(player_data['category_id']).get()
        if not category_doc.exists:
            raise HTTPException(status_code=404, detail="Category not found")
        
        category_data = category_doc.to_dict()
        
        # Check if user owns the event
        if not await check_event_ownership(category_data['event_id'], current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only delete players for events you created"
            )
        
        # Delete the player
        db.collection('players').document(player_id).delete()
        
        return {"message": "Player deleted successfully"}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

# ============= AUCTION CONTROL ROUTES =============

@api_router.post("/auction/start/{event_id}")
async def start_auction(event_id: str, current_user: dict = Depends(require_event_organizer)):
    """Start auction for an event - only event owner can start"""
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only start auctions for events you created"
            )

        if _USE_POSTGRES and _pg:
            _pg.update_event(event_id, {'status': AuctionStatus.IN_PROGRESS.value})
            _pg.upsert_auction_state(event_id, {
                'status': AuctionStatus.IN_PROGRESS.value,
                'current_player_id': None,
                'current_bid': None,
                'current_team_id': None,
                'current_team_name': None,
                'timer_started_at': None,
                'timer_duration': 60,
            })
            return {"message": "Auction started successfully"}

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Update event status
        db.collection('events').document(event_id).update({
            'status': AuctionStatus.IN_PROGRESS.value
        })
        
        # Create or update auction state
        auction_state_id = f"auction_{event_id}"
        auction_state = {
            'id': auction_state_id,
            'event_id': event_id,
            'current_player_id': None,
            'current_bid': None,
            'current_team_id': None,
            'current_team_name': None,
            'timer_started_at': None,
            'timer_duration': 60,
            'status': AuctionStatus.IN_PROGRESS.value,
            'bid_history': []
        }
        
        db.collection('auction_state').document(auction_state_id).set(auction_state)
        
        return {"message": "Auction started successfully"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/auction/pause/{event_id}")
async def pause_auction(event_id: str, current_user: dict = Depends(require_event_organizer)):
    """Pause auction - only event owner can pause"""
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only pause auctions for events you created"
            )

        if _USE_POSTGRES and _pg:
            _pg.update_event(event_id, {'status': AuctionStatus.PAUSED.value})
            _pg.upsert_auction_state(event_id, {'status': AuctionStatus.PAUSED.value})
            return {"message": "Auction paused"}

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        db.collection('events').document(event_id).update({
            'status': AuctionStatus.PAUSED.value
        })
        
        auction_state_id = f"auction_{event_id}"
        db.collection('auction_state').document(auction_state_id).update({
            'status': AuctionStatus.PAUSED.value
        })
        
        return {"message": "Auction paused"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/auction/timer/{event_id}")
async def set_auction_timer(
    event_id: str,
    payload: dict,
    current_user: dict = Depends(require_event_organizer),
):
    """
    Publish the organizer's countdown so display boards can mirror it.
    Body: { running: bool, remaining: int (seconds), duration?: int }
    """
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only control auctions for events you created",
            )
        payload = payload or {}
        try:
            remaining = max(0, int(payload.get("remaining") or 0))
            duration = int(payload.get("duration") or remaining or 60)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="remaining/duration must be numbers")
        timer = {
            "running": bool(payload.get("running")),
            "remaining": remaining,
            "duration": duration,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        if _USE_POSTGRES and _pg:
            _pg.set_timer_state(event_id, timer)
            return {"message": "Timer updated", "timer": timer}
        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        auction_state_id = f"auction_{event_id}"
        db.collection("auction_state").document(auction_state_id).set(
            {"timer": timer}, merge=True
        )
        return {"message": "Timer updated", "timer": timer}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@api_router.post("/auction/spin/{event_id}")
async def start_player_spin(
    event_id: str,
    payload: dict,
    current_user: dict = Depends(require_event_organizer),
):
    """
    Broadcast spinning-wheel selection to control + public boards.
    Does not put the player on the block yet — call next-player after the animation.
    Body: { winner_id: str, players: [{id, name, photo_url?, position?, base_price?}, ...] }
    """
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only control auctions for events you created",
            )

        winner_id = (payload or {}).get("winner_id")
        players_in = (payload or {}).get("players") or []
        if not winner_id:
            raise HTTPException(status_code=400, detail="winner_id is required")
        if not isinstance(players_in, list) or len(players_in) < 2:
            raise HTTPException(status_code=400, detail="At least 2 players required for the wheel")

        # Public-safe, capped list for canvas performance
        clean_players = []
        seen = set()
        for p in players_in[:48]:
            if not isinstance(p, dict):
                continue
            pid = p.get("id")
            if not pid or pid in seen:
                continue
            seen.add(pid)
            clean_players.append(
                {
                    "id": pid,
                    "name": p.get("name") or "Player",
                    "photo_url": p.get("photo_url"),
                    "position": p.get("position"),
                    "base_price": p.get("base_price"),
                }
            )
        if winner_id not in seen:
            raise HTTPException(status_code=400, detail="winner_id must be in players list")
        if len(clean_players) < 2:
            raise HTTPException(status_code=400, detail="At least 2 players required for the wheel")

        spin = {
            "winner_id": winner_id,
            "players": clean_players,
            "started_at": datetime.now(timezone.utc).isoformat(),
        }

        if _USE_POSTGRES and _pg:
            state = _pg.set_spin_state(event_id, spin)
            return {"message": "Spin started", "spin": state.get("spin") or spin}

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")

        auction_state_id = f"auction_{event_id}"
        state_ref = db.collection("auction_state").document(auction_state_id)
        state_doc = state_ref.get()
        if state_doc.exists:
            state_ref.update({"spin": spin})
        else:
            state_ref.set(
                {
                    "id": auction_state_id,
                    "event_id": event_id,
                    "status": AuctionStatus.IN_PROGRESS.value,
                    "timer_duration": 60,
                    "spin": spin,
                    "bid_history": [],
                },
                merge=True,
            )
        return {"message": "Spin started", "spin": spin}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@api_router.post("/auction/next-player/{event_id}")
async def next_player(event_id: str, player_id: str, current_user: dict = Depends(require_event_organizer)):
    """Set next player for bidding - only event owner can control"""
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only control auctions for events you created"
            )

        if _USE_POSTGRES and _pg:
            try:
                result = _pg.set_next_player(event_id, player_id)
            except ValueError as ve:
                raise HTTPException(status_code=404 if "not found" in str(ve).lower() else 400, detail=str(ve))
            held = result.get("held_players") or []
            msg = f"Player {result['player_name']} set as current for bidding"
            if held:
                names = ", ".join(h.get("player_name") or "player" for h in held)
                msg += f" · previous on hold: {names}"
            return {
                "message": msg,
                "player_id": result['player_id'],
                "player_name": result['player_name'],
                "base_price": result['base_price'],
                "held_players": held,
            }

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Get player details
        player_doc = db.collection('players').document(player_id).get()
        if not player_doc.exists:
            raise HTTPException(status_code=404, detail="Player not found")
        
        player_data = player_doc.to_dict()
        if (player_data.get("status") or "").lower() == PlayerStatus.SOLD.value:
            raise HTTPException(status_code=400, detail="Cannot put a sold player on the block")
        
        # Previous CURRENT players (without sale) → on_hold
        held_players = []
        current_players = db.collection('players').where('event_id', '==', event_id).where('status', '==', PlayerStatus.CURRENT.value).get()
        for current_player_doc in current_players:
            if current_player_doc.id == player_id:
                continue
            pdata = current_player_doc.to_dict() or {}
            db.collection('players').document(current_player_doc.id).update({
                'status': PlayerStatus.ON_HOLD.value
            })
            held_players.append({
                "player_id": current_player_doc.id,
                "player_name": pdata.get("name"),
            })
        
        # Update auction state (also clear any active spin)
        auction_state_id = f"auction_{event_id}"
        db.collection('auction_state').document(auction_state_id).update({
            'current_player_id': player_id,
            'current_bid': player_data['base_price'],
            'current_team_id': None,
            'current_team_name': None,
            'timer_started_at': datetime.now(timezone.utc).isoformat(),
            'bid_history': [],
            'spin': None,
        })
        
        # Update player status
        db.collection('players').document(player_id).update({
            'status': PlayerStatus.CURRENT.value
        })
        
        msg = f"Player {player_data['name']} set as current for bidding"
        if held_players:
            names = ", ".join(h.get("player_name") or "player" for h in held_players)
            msg += f" · previous on hold: {names}"
        return {
            "message": msg,
            "player_id": player_id,
            "player_name": player_data['name'],
            "base_price": player_data['base_price'],
            "held_players": held_players,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/auctions/{event_id}/fix-current-players")
async def fix_current_players(event_id: str, current_user: dict = Depends(require_event_organizer)):
    """Fix multiple CURRENT players by resetting all to AVAILABLE except the one in auction state"""
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only fix players for events you created"
            )

        if _USE_POSTGRES and _pg:
            state = _pg.get_auction_state(event_id)
            actual_current_player_id = state.get('current_player_id') if state else None
            fixed_count = _pg.clear_current_players(event_id, except_player_id=actual_current_player_id)
            return {
                "message": f"Fixed {fixed_count} players with incorrect CURRENT status",
                "fixed_count": fixed_count,
                "actual_current_player": actual_current_player_id
            }

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Get auction state to find the actual current player
        auction_state_id = f"auction_{event_id}"
        state_doc = db.collection('auction_state').document(auction_state_id).get()
        actual_current_player_id = None
        
        if state_doc.exists:
            state_data = state_doc.to_dict()
            actual_current_player_id = state_data.get('current_player_id')
        
        # Find all players with CURRENT status
        current_players = db.collection('players').where('event_id', '==', event_id).where('status', '==', PlayerStatus.CURRENT.value).get()
        
        fixed_count = 0
        for current_player_doc in current_players:
            player_id = current_player_doc.id
            
            # If this is not the actual current player, reset to available
            if player_id != actual_current_player_id:
                db.collection('players').document(player_id).update({
                    'status': PlayerStatus.AVAILABLE.value
                })
                fixed_count += 1
        
        return {
            "message": f"Fixed {fixed_count} players with incorrect CURRENT status",
            "fixed_count": fixed_count,
            "actual_current_player": actual_current_player_id
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

def _firestore_last_result_sold(player_id, player_data, team_id, team_data, price):
    """last_result snapshot for a sold lot on the Firestore backend.

    Mirrors pg_repo._set_last_result exactly (same field names, same
    ``at`` ISO timestamp): the LED board and the stream overlay drive
    their 12-second SOLD/UNSOLD flash from ``state.last_result``.
    The Firestore sale paths never wrote it, so the flash never fired
    on the live backend.
    """
    team_data = team_data or {}
    return {
        "type": "sold",
        "player_id": player_id,
        "player_name": player_data.get("name"),
        "photo_url": player_data.get("photo_url"),
        "team_id": team_id,
        "team_name": team_data.get("name"),
        "team_logo_url": team_data.get("logo_url"),
        "team_color": team_data.get("color"),
        "price": price,
        "at": datetime.now(timezone.utc).isoformat(),
    }


def _firestore_last_result_unsold(player_id, player_data):
    """last_result snapshot for an unsold lot (mirrors the Postgres shape)."""
    return {
        "type": "unsold",
        "player_id": player_id,
        "player_name": player_data.get("name"),
        "photo_url": player_data.get("photo_url"),
        "team_id": None,
        "team_name": None,
        "price": None,
        "at": datetime.now(timezone.utc).isoformat(),
    }


def _enrich_last_result_serial(auction, player_lookup) -> None:
    """Stash the stored serial (issue #91) on last_result, so the public
    board's celebration frame — built from last_result, with no player
    row — can show the just-sold/unsold player's serial."""
    if not auction:
        return
    lr = auction.get("last_result")
    if not isinstance(lr, dict) or not lr.get("player_id"):
        return
    if isinstance(lr.get("serial_number"), int):
        return
    try:
        player = player_lookup(lr["player_id"])
    except Exception:
        return
    if player and isinstance(player.get("serial_number"), int):
        auction["last_result"] = {
            **lr,
            "serial_number": player["serial_number"],
        }


def _stored_serial_for_state(player_lookup, state: dict) -> Optional[int]:
    """Stored serial (issue #91) for the player on the block — or for
    the just-sold/unsold player in the celebration frame, when the block
    has already been cleared. None when the player has no serial yet."""
    player_id = state.get("current_player_id")
    if not player_id:
        player_id = (state.get("last_result") or {}).get("player_id")
    if not player_id:
        return None
    try:
        player = player_lookup(player_id)
    except Exception:
        return None
    if not player:
        return None
    serial = player.get("serial_number")
    return int(serial) if isinstance(serial, int) else None


@api_router.get("/auction/state/{event_id}", response_model=AuctionState)
async def get_auction_state(event_id: str):
    """Get current auction state"""
    try:

        if _USE_POSTGRES and _pg:
            state = _pg.get_auction_state(event_id)
            if not state:
                return AuctionState(
                    id=f"auction_{event_id}",
                    event_id=event_id,
                    status=AuctionStatus.NOT_STARTED,
                )
            # Ensure id field
            if 'id' not in state:
                state['id'] = f"auction_{event_id}"
            # Stored serial (issue #91): the player on the block shows
            # their assigned serial_number, not a computed N of M.
            state["player_number"] = _stored_serial_for_state(
                _pg.get_player, state
            )
            return AuctionState(**state)
        if not db:
            raise HTTPException(status_code=503, detail="Database not available")

        auction_state_id = f"auction_{event_id}"
        state_doc = db.collection('auction_state').document(auction_state_id).get()

        if not state_doc.exists:
            # Return default state
            return AuctionState(
                id=auction_state_id,
                event_id=event_id,
                status=AuctionStatus.NOT_STARTED
            )

        state = state_doc.to_dict()
        # Docs written before id/event_id were stored (or by a path that
        # omits them) fail AuctionState validation with a 400, so the
        # organizer board loads nothing at all. The Postgres path above
        # already fills these in — mirror it here.
        if 'id' not in state:
            state['id'] = auction_state_id
        if 'event_id' not in state:
            state['event_id'] = event_id

        def _firestore_player(player_id: str) -> Optional[dict]:
            pdoc = db.collection('players').document(player_id).get()
            return {**pdoc.to_dict(), 'id': pdoc.id} if pdoc.exists else None

        state["player_number"] = _stored_serial_for_state(
            _firestore_player, state
        )
        return AuctionState(**state)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

# ============= TEAM BUDGET ANALYSIS =============

@api_router.get("/teams/{team_id}/budget-analysis/{event_id}")
async def get_team_budget_analysis(team_id: str, event_id: str):
    """Get detailed budget analysis including base price obligations"""
    try:
        if _USE_POSTGRES and _pg:
            team_data = _pg.get_team(team_id)
            if not team_data:
                raise HTTPException(status_code=404, detail="Team not found")
            categories = [Category(**c) for c in _pg.list_categories(event_id)]
            team_players = _pg.list_players_for_team(team_id)
            try:
                from utils.base_price_calculator import (
                    calculate_base_price_requirements,
                    calculate_effective_budget,
                    get_category_player_count,
                )
            except ImportError as e:
                logger.error(f"Failed to import base_price_calculator: {e}")
                return {
                    'team': team_data,
                    'base_price_requirements': {'total_base_price_obligation': 0, 'category_obligations': {}},
                    'budget_analysis': {
                        'total_budget': team_data['budget'],
                        'spent': team_data['spent'],
                        'remaining_budget': team_data['remaining'],
                        'base_price_obligations': 0,
                        'effective_budget': team_data['remaining'],
                        'can_bid': team_data['remaining'] > 0
                    },
                    'category_breakdown': {}
                }
            player_count_by_category = get_category_player_count(team_players, categories)
            base_price_reqs = calculate_base_price_requirements(categories, player_count_by_category)
            budget_info = calculate_effective_budget(
                team_data['budget'], team_data['spent'], base_price_reqs['total_base_price_obligation']
            )
            return {
                'team': team_data,
                'base_price_requirements': base_price_reqs,
                'budget_analysis': budget_info,
                'category_breakdown': player_count_by_category,
            }

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Get team details
        team_doc = db.collection('teams').document(team_id).get()
        if not team_doc.exists:
            raise HTTPException(status_code=404, detail="Team not found")
        
        team_data = team_doc.to_dict()
        
        # Get categories
        categories_docs = db.collection('categories').where('event_id', '==', event_id).stream()
        categories = [Category(**doc.to_dict()) for doc in categories_docs]
        
        # Get team players
        team_players_docs = db.collection('players').where('sold_to_team_id', '==', team_id).where('status', '==', 'sold').stream()
        team_players = [doc.to_dict() for doc in team_players_docs]
        
        # Calculate base price analysis
        try:
            from utils.base_price_calculator import (
                calculate_base_price_requirements, 
                calculate_effective_budget, 
                get_category_player_count
            )
        except ImportError as e:
            logger.error(f"Failed to import base_price_calculator: {e}")
            # Return basic budget info without base price calculations
            return {
                'team': team_data,
                'base_price_requirements': {'total_base_price_obligation': 0, 'category_obligations': {}},
                'budget_analysis': {
                    'total_budget': team_data['budget'],
                    'spent': team_data['spent'],
                    'remaining_budget': team_data['remaining'],
                    'base_price_obligations': 0,
                    'effective_budget': team_data['remaining'],
                    'can_bid': team_data['remaining'] > 0
                },
                'category_breakdown': {}
            }
        
        player_count_by_category = get_category_player_count(team_players, categories)
        base_price_reqs = calculate_base_price_requirements(categories, player_count_by_category)
        budget_info = calculate_effective_budget(team_data['budget'], team_data['spent'], base_price_reqs['total_base_price_obligation'])
        
        return {
            'team': team_data,
            'base_price_requirements': base_price_reqs,
            'budget_analysis': budget_info,
            'category_breakdown': base_price_reqs['category_obligations']
        }
        
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

def _resolve_category(categories, player_category):
    """Find a category by id or case-insensitive name.

    Callers pass the on-block player's category; the frontend sends the
    category name, other callers may send the id. Returns the Category
    or None when it cannot be resolved.
    """
    if not player_category:
        return None
    needle = str(player_category).strip().lower()
    for cat in categories:
        if str(getattr(cat, "id", "")).lower() == needle:
            return cat
        if cat.name.lower() == needle:
            return cat
    return None


def _adjusted_obligations_for_category(categories, base_price_reqs, player_category):
    """Base-price obligations after buying one player of the given category.

    Buying a player that fills a still-needed minimum slot in that
    category drops one base price off the reserve. The obligations map
    is keyed by category ID, so the lookup must use the resolved
    category's id — looking the category NAME up in it (the old code)
    never matched, so the adjustment silently never applied.
    """
    total = base_price_reqs.get("total_base_price_obligation") or 0
    cat = _resolve_category(categories, player_category)
    if cat is None:
        return total
    entry = (base_price_reqs.get("category_obligations") or {}).get(cat.id)
    if entry and (entry.get("remaining_needed") or 0) > 0:
        return total - cat.base_price
    return total


def _category_limit_status(categories, player_count_by_category, player_category):
    """Would-be category-max state for buying one more player of a category.

    Returns None when the category cannot be resolved. Otherwise the
    category's min/max, how many the team already holds, and whether
    the team is already at the maximum. This is a warning, never a
    block — the operator may still proceed.
    """
    cat = _resolve_category(categories, player_category)
    if cat is None:
        return None
    current = (player_count_by_category or {}).get(cat.id, 0)
    return {
        "category_id": cat.id,
        "category_name": cat.name,
        "min_players": cat.min_players,
        "max_players": cat.max_players,
        "current_count": current,
        "remaining_slots": max(0, cat.max_players - current),
        "at_max": current >= cat.max_players,
    }


def _category_summary(categories):
    """Small category descriptors for the safe-bid summary response."""
    return [
        {
            "id": cat.id,
            "name": cat.name,
            "min_players": cat.min_players,
            "max_players": cat.max_players,
            "base_price": cat.base_price,
        }
        for cat in categories
    ]


@api_router.get("/teams/{team_id}/max-safe-bid/{event_id}")
async def get_max_safe_bid_amount(team_id: str, event_id: str, player_category: str = None):
    """Calculate maximum amount a team can safely bid while maintaining base price obligations"""
    try:
        if _USE_POSTGRES and _pg:
            team_data = _pg.get_team(team_id)
            if not team_data:
                raise HTTPException(status_code=404, detail="Team not found")
            categories = []
            for cat_data in _pg.list_categories(event_id):
                if 'base_price' not in cat_data or cat_data['base_price'] is None:
                    cat_data['base_price'] = cat_data.get('base_price_min', 50000)
                cat_data.pop('base_price_min', None)
                cat_data.pop('base_price_max', None)
                categories.append(Category(**cat_data))
            team_players = _pg.list_players_for_team(team_id)
        elif not db:
            raise HTTPException(status_code=503, detail="Database not available")
        else:
            # Get team details
            team_doc = db.collection('teams').document(team_id).get()
            if not team_doc.exists:
                raise HTTPException(status_code=404, detail="Team not found")
            
            team_data = team_doc.to_dict()
            
            # Get categories
            categories_docs = db.collection('categories').where('event_id', '==', event_id).stream()
            categories = []
            for cat in categories_docs:
                cat_data = cat.to_dict()
                # Handle transition from old model to new model
                if 'base_price' not in cat_data:
                    cat_data['base_price'] = cat_data.get('base_price_min', 50000)
                cat_data.pop('base_price_min', None)
                cat_data.pop('base_price_max', None)
                categories.append(Category(**cat_data))
            
            # Get team players
            team_players_docs = db.collection('players').where('sold_to_team_id', '==', team_id).where('status', '==', 'sold').stream()
            team_players = [doc.to_dict() for doc in team_players_docs]
        
        # Calculate base price analysis
        try:
            from utils.base_price_calculator import (
                calculate_base_price_requirements, 
                get_category_player_count
            )
        except ImportError as e:
            logger.error(f"Failed to import base_price_calculator: {e}")
            return {
                'max_safe_bid': team_data['remaining'],
                'remaining_budget': team_data['remaining'],
                'base_price_obligations': 0,
                'can_bid_safely': team_data['remaining'] > 0,
                'warning': "Base price calculations not available"
            }
        
        player_count_by_category = get_category_player_count(team_players, categories)
        base_price_reqs = calculate_base_price_requirements(categories, player_count_by_category)
        
        # Calculate maximum safe bid
        remaining_budget = team_data['remaining']
        total_obligations = base_price_reqs['total_base_price_obligation']
        
        # If bidding on a specific category, adjust obligations: buying a
        # player that fills a still-needed minimum slot in that category
        # drops one base price off the reserve.
        adjusted_obligations = _adjusted_obligations_for_category(
            categories, base_price_reqs, player_category
        )
        
        # Maximum safe bid = remaining budget - adjusted obligations
        max_safe_bid = max(0, remaining_budget - adjusted_obligations)
        
        # Add some buffer to ensure safety (e.g., keep at least 10% buffer)
        buffer_amount = max(10000, int(adjusted_obligations * 0.1))  # 10% buffer or 10k, whichever is higher
        max_safe_bid_with_buffer = max(0, max_safe_bid - buffer_amount)
        
        return {
            'max_safe_bid': max_safe_bid,
            'max_safe_bid_with_buffer': max_safe_bid_with_buffer,
            'remaining_budget': remaining_budget,
            'base_price_obligations': adjusted_obligations,
            'buffer_amount': buffer_amount,
            'can_bid_safely': max_safe_bid > 0,
            'category_obligations': base_price_reqs['category_obligations'],
            'category_limit': _category_limit_status(
                categories, player_count_by_category, player_category
            ),
            'recommendation': {
                'suggested_max_bid': max_safe_bid_with_buffer,
                'message': f"Suggested maximum bid: ₹{max_safe_bid_with_buffer:,} (includes safety buffer)"
            }
        }
        
    except Exception as e:
        logger.error(f"Error calculating max safe bid: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/auctions/{event_id}/teams-safe-bid-summary")
async def get_all_teams_safe_bid_summary(event_id: str, player_category: str = None):
    """Get safe bid summary for all teams in an auction (for super admin view)"""
    try:
        if _USE_POSTGRES and _pg:
            teams_data = _pg.list_teams(event_id)
            categories = []
            for cat_data in _pg.list_categories(event_id):
                if 'base_price' not in cat_data or cat_data['base_price'] is None:
                    cat_data['base_price'] = cat_data.get('base_price_min', 50000)
                cat_data.pop('base_price_min', None)
                cat_data.pop('base_price_max', None)
                categories.append(Category(**cat_data))
            try:
                from utils.base_price_calculator import (
                    calculate_base_price_requirements,
                    get_category_player_count,
                )
            except ImportError as e:
                logger.error(f"Failed to import base_price_calculator: {e}")
                return {'teams': [], 'error': 'Base price calculations not available'}
            summary = []
            for team_data in teams_data:
                team_players = _pg.list_players_for_team(team_data['id'])
                player_count_by_category = get_category_player_count(team_players, categories)
                base_price_reqs = calculate_base_price_requirements(categories, player_count_by_category)
                remaining_budget = team_data.get('remaining') or 0
                total_obligations = base_price_reqs.get('total_base_price_obligation') or 0
                adjusted_obligations = _adjusted_obligations_for_category(
                    categories, base_price_reqs, player_category
                )
                max_safe_bid = max(0, remaining_budget - adjusted_obligations)
                # Match Firestore payload shape used by AuctionControl / AuctionDisplay
                buffer_amount = max(10000, int(adjusted_obligations * 0.1)) if adjusted_obligations else 10000
                max_safe_bid_with_buffer = max(0, max_safe_bid - buffer_amount)
                summary.append({
                    'team_id': team_data['id'],
                    'team_name': team_data.get('name', 'Unknown Team'),
                    'logo_url': team_data.get('logo_url'),
                    'budget': team_data.get('budget') or 0,
                    'total_budget': team_data.get('budget') or 0,
                    'spent': team_data.get('spent') or 0,
                    'remaining': remaining_budget,
                    'remaining_budget': remaining_budget,
                    'players_count': team_data.get('players_count') or len(team_players),
                    'base_price_obligations': adjusted_obligations,
                    'max_safe_bid': max_safe_bid,
                    'max_safe_bid_with_buffer': max_safe_bid_with_buffer,
                    'buffer_amount': buffer_amount,
                    'can_bid_safely': max_safe_bid > 0,
                    'category_status': base_price_reqs.get('category_obligations', {}),
                    'category_counts': player_count_by_category,
                    'risk_level': (
                        'low' if max_safe_bid_with_buffer > 100000
                        else 'medium' if max_safe_bid_with_buffer > 50000
                        else 'high'
                    ),
                })
            summary.sort(key=lambda x: x['max_safe_bid_with_buffer'], reverse=True)
            return {
                'teams': summary,
                'event_id': event_id,
                'player_category': player_category,
                'total_teams': len(summary),
                'categories': _category_summary(categories),
            }

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Get all teams for the event
        teams_docs = db.collection('teams').where('event_id', '==', event_id).stream()
        teams_data = []
        
        # Get categories for the event
        categories_docs = db.collection('categories').where('event_id', '==', event_id).stream()
        categories = []
        for cat in categories_docs:
            cat_data = cat.to_dict()
            # Handle transition from old model to new model
            if 'base_price' not in cat_data:
                cat_data['base_price'] = cat_data.get('base_price_min', 50000)
            cat_data.pop('base_price_min', None)
            cat_data.pop('base_price_max', None)
            categories.append(Category(**cat_data))
        
        # Import calculator functions
        try:
            from utils.base_price_calculator import (
                calculate_base_price_requirements, 
                get_category_player_count
            )
        except ImportError as e:
            logger.error(f"Failed to import base_price_calculator: {e}")
            return {'teams': [], 'error': 'Base price calculations not available'}
        
        for team_doc in teams_docs:
            team_data = team_doc.to_dict()
            team_id = team_doc.id
            
            # Get team players
            team_players_docs = db.collection('players').where('sold_to_team_id', '==', team_id).where('status', '==', 'sold').stream()
            team_players = [doc.to_dict() for doc in team_players_docs]
            
            # Calculate base price analysis
            player_count_by_category = get_category_player_count(team_players, categories)
            base_price_reqs = calculate_base_price_requirements(categories, player_count_by_category)
            
            # Calculate maximum safe bid
            remaining_budget = team_data.get('remaining', 0)
            total_obligations = base_price_reqs['total_base_price_obligation']
            
            # If bidding on a specific category, adjust obligations: buying
            # a player that fills a still-needed minimum slot in that
            # category drops one base price off the reserve.
            adjusted_obligations = _adjusted_obligations_for_category(
                categories, base_price_reqs, player_category
            )
            
            # Calculate safe bid amounts
            max_safe_bid = max(0, remaining_budget - adjusted_obligations)
            buffer_amount = max(10000, int(adjusted_obligations * 0.1))
            max_safe_bid_with_buffer = max(0, max_safe_bid - buffer_amount)
            
            teams_data.append({
                'team_id': team_id,
                'team_name': team_data.get('name', 'Unknown Team'),
                'total_budget': team_data.get('budget', 0),
                'spent': team_data.get('spent', 0),
                'remaining_budget': remaining_budget,
                'players_count': len(team_players),
                'base_price_obligations': adjusted_obligations,
                'max_safe_bid': max_safe_bid,
                'max_safe_bid_with_buffer': max_safe_bid_with_buffer,
                'buffer_amount': buffer_amount,
                'can_bid_safely': max_safe_bid > 0,
                'category_status': base_price_reqs['category_obligations'],
                'category_counts': player_count_by_category,
                'risk_level': 'low' if max_safe_bid_with_buffer > 100000 else 'medium' if max_safe_bid_with_buffer > 50000 else 'high'
            })
        
        # Sort by safe bidding capacity (descending)
        teams_data.sort(key=lambda x: x['max_safe_bid_with_buffer'], reverse=True)
        
        return {
            'teams': teams_data,
            'event_id': event_id,
            'player_category': player_category,
            'total_teams': len(teams_data),
            'categories': _category_summary(categories),
            'timestamp': int(time.time())
        }
        
    except Exception as e:
        logger.error(f"Error getting teams safe bid summary: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))

# ============= BIDDING ROUTES =============

class OrganizerBidCreate(BaseModel):
    """Organizer records a bid call for a team during live control.

    ``amount`` is optional: when omitted the server computes the next bid
    from the event's increment rules (issue #94) — base price for the
    opening call, then current bid + the tier increment. An explicit
    amount is the operator's manual override.
    """
    player_id: str
    event_id: str
    team_id: str
    amount: Optional[int] = None


class OperatorBidUndo(BaseModel):
    """Revert the latest bid for a lot (issue #94)."""
    player_id: str
    event_id: str


class OperatorBidEdit(BaseModel):
    """Correct the amount of the latest bid for a lot (issue #94)."""
    player_id: str
    event_id: str
    amount: int


def _operator_bid_context(event_id: str, player_id: str) -> dict:
    """Load what the increment engine needs: event tiers, player base
    price and the lot's current bid. Works on both backends."""
    if _USE_POSTGRES and _pg:
        event_data = _pg.get_event(event_id)
        if not event_data:
            raise HTTPException(status_code=404, detail="Event not found")
        player_data = _pg.get_player(player_id)
        if not player_data:
            raise HTTPException(status_code=404, detail="Player not found")
        state = _pg.get_auction_state(event_id) or {}
        tiers = normalize_tiers((event_data.get('rules') or {}).get('bid_increment_tiers'))
        return {
            'tiers': tiers,
            'base_price': player_data.get('base_price') or 0,
            'current_bid': state.get('current_bid'),
            'current_team_id': state.get('current_team_id'),
            'current_team_name': state.get('current_team_name'),
        }
    if not db:
        raise HTTPException(status_code=503, detail="Database not available")
    event_doc = db.collection('events').document(event_id).get()
    if not event_doc.exists:
        raise HTTPException(status_code=404, detail="Event not found")
    player_doc = db.collection('players').document(player_id).get()
    if not player_doc.exists:
        raise HTTPException(status_code=404, detail="Player not found")
    state_doc = db.collection('auction_state').document(f"auction_{event_id}").get()
    state = state_doc.to_dict() if state_doc.exists else {}
    tiers = normalize_tiers((event_doc.to_dict().get('rules') or {}).get('bid_increment_tiers'))
    return {
        'tiers': tiers,
        'base_price': player_doc.to_dict().get('base_price') or 0,
        'current_bid': state.get('current_bid'),
        'current_team_id': state.get('current_team_id'),
        'current_team_name': state.get('current_team_name'),
    }


@api_router.get("/auction/{event_id}/next-bid")
async def get_next_bid(
    event_id: str,
    player_id: str,
    current_user: dict = Depends(require_event_organizer),
):
    """Next operator bid for a lot under the event's increment rules
    (issue #94): the base price when no bid yet, else current bid +
    the tier increment. The organizer panel shows this amount on the
    team grid before the operator taps a logo."""
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only view bids for events you created",
            )
        ctx = _operator_bid_context(event_id, player_id)
        return {
            'event_id': event_id,
            'player_id': player_id,
            'current_bid': ctx['current_bid'],
            'current_team_id': ctx['current_team_id'],
            'current_team_name': ctx['current_team_name'],
            'base_price': ctx['base_price'],
            'next_amount': next_bid_amount(ctx['current_bid'], ctx['base_price'], ctx['tiers']),
            'tiers': ctx['tiers'],
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@api_router.post("/bids/organizer-place", response_model=Bid)
async def organizer_place_bid(
    bid_data: OrganizerBidCreate,
    current_user: dict = Depends(require_event_organizer),
):
    """Event organizer records a bid on behalf of a team (live control / auctioneer desk)."""
    try:
        if not await check_event_ownership(bid_data.event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only record bids for events you created",
            )
        # No explicit amount: bid the rule amount (issue #94). The panel
        # sends no amount when the operator taps a team logo.
        if bid_data.amount is None:
            ctx = _operator_bid_context(bid_data.event_id, bid_data.player_id)
            bid_data.amount = next_bid_amount(
                ctx['current_bid'], ctx['base_price'], ctx['tiers']
            )
        if _USE_POSTGRES and _pg:
            team_data = _pg.get_team(bid_data.team_id)
            if not team_data or team_data.get('event_id') != bid_data.event_id:
                raise HTTPException(status_code=404, detail="Team not found for this event")
            if (team_data.get('remaining') or 0) < bid_data.amount:
                raise HTTPException(status_code=400, detail="Insufficient team budget")
            try:
                bid = _pg.place_bid_atomic(
                    player_id=bid_data.player_id,
                    event_id=bid_data.event_id,
                    team_id=bid_data.team_id,
                    team_name=team_data.get('name') or 'Team',
                    amount=bid_data.amount,
                )
            except ValueError as ve:
                raise HTTPException(status_code=400, detail=str(ve))
            return Bid(**bid)

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        team_doc = db.collection('teams').document(bid_data.team_id).get()
        if not team_doc.exists:
            raise HTTPException(status_code=404, detail="Team not found")
        team_data = team_doc.to_dict()
        if team_data.get('event_id') != bid_data.event_id:
            raise HTTPException(status_code=400, detail="Team does not belong to this event")
        remaining = team_data.get('remaining', team_data.get('budget', 0) - team_data.get('spent', 0))
        if remaining < bid_data.amount:
            raise HTTPException(status_code=400, detail="Insufficient team budget")

        # Load auction state
        state_id = f"auction_{bid_data.event_id}"
        state_ref = db.collection('auction_state').document(state_id)
        state_doc = state_ref.get()
        if not state_doc.exists:
            raise HTTPException(status_code=400, detail="Auction not started")
        state = state_doc.to_dict()
        current_bid = state.get('current_bid') or 0
        if bid_data.amount <= current_bid:
            raise HTTPException(status_code=400, detail="Bid must be higher than current bid")

        bid_id = str(uuid.uuid4())
        now = datetime.now(timezone.utc).isoformat()
        bid_doc = {
            'id': bid_id,
            'player_id': bid_data.player_id,
            'event_id': bid_data.event_id,
            'team_id': bid_data.team_id,
            'team_name': team_data.get('name'),
            'amount': bid_data.amount,
            'timestamp': now,
        }
        db.collection('bids').document(bid_id).set(bid_doc)
        history = list(state.get('bid_history') or [])
        history.append(bid_doc)
        state_ref.update({
            'current_bid': bid_data.amount,
            'current_team_id': bid_data.team_id,
            'current_team_name': team_data.get('name'),
            'timer_started_at': now,
            'current_player_id': state.get('current_player_id') or bid_data.player_id,
            'bid_history': history[-50:],
        })
        return Bid(**bid_doc)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@api_router.post("/bids/undo-last")
async def undo_last_operator_bid(
    undo_data: OperatorBidUndo,
    current_user: dict = Depends(require_event_organizer),
):
    """Revert the latest bid for a lot (issue #94 undo).

    Removes the last bid call and restores the auction state — the same
    state the organizer and public boards read — to the previous bid,
    or clears the current bid/team when no bids remain.
    """
    try:
        if not await check_event_ownership(undo_data.event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only undo bids for events you created",
            )
        if _USE_POSTGRES and _pg:
            try:
                return _pg.undo_last_bid_atomic(undo_data.event_id, undo_data.player_id)
            except ValueError as ve:
                raise HTTPException(status_code=400, detail=str(ve))
        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        state_id = f"auction_{undo_data.event_id}"
        state_ref = db.collection('auction_state').document(state_id)
        state_doc = state_ref.get()
        if not state_doc.exists:
            raise HTTPException(status_code=400, detail="Auction not started")
        state = state_doc.to_dict()
        history = list(state.get('bid_history') or [])
        player_bids = [b for b in history if b.get('player_id') == undo_data.player_id]
        if not player_bids:
            raise HTTPException(status_code=400, detail="No bids to undo for this player")
        undone = player_bids[-1]
        undone_idx = max(
            i for i, b in enumerate(history)
            if b.get('player_id') == undo_data.player_id
        )
        del history[undone_idx]
        db.collection('bids').document(undone['id']).delete()
        remaining = [b for b in history if b.get('player_id') == undo_data.player_id]
        previous = remaining[-1] if remaining else None
        state_ref.update({
            'current_bid': previous['amount'] if previous else None,
            'current_team_id': previous['team_id'] if previous else None,
            'current_team_name': previous.get('team_name') if previous else None,
            'timer_started_at': previous.get('timestamp') if previous else None,
            'bid_history': history[-50:],
        })
        return {
            'undone_bid': undone,
            'current_bid': previous['amount'] if previous else None,
            'current_team_id': previous['team_id'] if previous else None,
            'current_team_name': previous.get('team_name') if previous else None,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@api_router.post("/bids/{bid_id}/edit", response_model=Bid)
async def edit_operator_bid(
    bid_id: str,
    edit_data: OperatorBidEdit,
    current_user: dict = Depends(require_event_organizer),
):
    """Correct the amount of the latest bid for a lot (issue #94 manual
    edit — e.g. the operator tapped the wrong amount). Only the latest
    bid for the player may be edited; the new amount must stay above
    the previous bid (or at/above base price when it is the only bid)
    and within the bidding team's remaining budget. Updates the same
    auction state the boards display."""
    try:
        if not await check_event_ownership(edit_data.event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only edit bids for events you created",
            )
        if edit_data.amount is None or int(edit_data.amount) <= 0:
            raise HTTPException(status_code=400, detail="Bid amount must be a positive integer")
        if _USE_POSTGRES and _pg:
            try:
                bid = _pg.edit_last_bid_atomic(
                    edit_data.event_id, edit_data.player_id, bid_id, int(edit_data.amount)
                )
            except ValueError as ve:
                raise HTTPException(status_code=400, detail=str(ve))
            return Bid(**bid)
        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        state_id = f"auction_{edit_data.event_id}"
        state_ref = db.collection('auction_state').document(state_id)
        state_doc = state_ref.get()
        if not state_doc.exists:
            raise HTTPException(status_code=400, detail="Auction not started")
        state = state_doc.to_dict()
        history = list(state.get('bid_history') or [])
        player_bids = [b for b in history if b.get('player_id') == edit_data.player_id]
        if not player_bids:
            raise HTTPException(status_code=400, detail="No bids to edit for this player")
        latest = player_bids[-1]
        if latest.get('id') != bid_id:
            raise HTTPException(
                status_code=400, detail="Only the latest bid for this player can be edited"
            )
        previous = player_bids[-2] if len(player_bids) > 1 else None
        if previous:
            if int(edit_data.amount) <= previous['amount']:
                raise HTTPException(
                    status_code=400, detail="Edited bid must be higher than the previous bid"
                )
        else:
            player_doc = db.collection('players').document(edit_data.player_id).get()
            base_price = player_doc.to_dict().get('base_price') or 0 if player_doc.exists else 0
            if int(edit_data.amount) < base_price:
                raise HTTPException(
                    status_code=400, detail="Edited bid must be at least the player's base price"
                )
        team_doc = db.collection('teams').document(latest['team_id']).get()
        if not team_doc.exists:
            raise HTTPException(status_code=404, detail="Team not found")
        remaining = team_doc.to_dict().get('remaining', 0)
        if remaining < int(edit_data.amount):
            raise HTTPException(status_code=400, detail="Insufficient team budget")
        updated = dict(latest, amount=int(edit_data.amount))
        latest_idx = max(
            i for i, b in enumerate(history)
            if b.get('player_id') == edit_data.player_id
        )
        history[latest_idx] = updated
        db.collection('bids').document(bid_id).update({'amount': int(edit_data.amount)})
        state_ref.update({
            'current_bid': int(edit_data.amount),
            'current_team_id': latest['team_id'],
            'current_team_name': latest.get('team_name'),
            'bid_history': history[-50:],
        })
        return Bid(**updated)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@api_router.post("/bids/place")
async def place_bid(bid_data: BidCreate, current_user: dict = Depends(require_team_admin)):
    """Place a bid on a player"""
    try:
        if _USE_POSTGRES and _pg:
            user = _pg.get_user(current_user['uid'])
            if not user or not user.get('team_id'):
                raise HTTPException(status_code=400, detail="User not associated with a team")
            team_id = user['team_id']
            team_data = _pg.get_team(team_id)
            if not team_data:
                raise HTTPException(status_code=404, detail="Team not found")
            categories = [Category(**c) for c in _pg.list_categories(bid_data.event_id)]
            team_players = [
                p for p in _pg.list_players_for_event(bid_data.event_id)
                if p.get('sold_to_team_id') == team_id and p.get('status') == 'sold'
            ]
            try:
                from utils.base_price_calculator import (
                    calculate_base_price_requirements,
                    calculate_effective_budget,
                    validate_bid_against_obligations,
                    get_category_player_count,
                )
                player_count_by_category = get_category_player_count(team_players, categories)
                base_price_reqs = calculate_base_price_requirements(categories, player_count_by_category)
                budget_info = calculate_effective_budget(
                    team_data['budget'], team_data['spent'], base_price_reqs['total_base_price_obligation']
                )
                bid_validation = validate_bid_against_obligations(bid_data.amount, budget_info)
                if not bid_validation['valid']:
                    raise HTTPException(status_code=400, detail=bid_validation['reason'])
            except ImportError:
                pass
            if team_data['remaining'] < bid_data.amount:
                raise HTTPException(status_code=400, detail="Insufficient budget")
            try:
                bid = _pg.place_bid_atomic(
                    player_id=bid_data.player_id,
                    event_id=bid_data.event_id,
                    team_id=team_id,
                    team_name=team_data['name'],
                    amount=bid_data.amount,
                )
            except ValueError as ve:
                raise HTTPException(status_code=400, detail=str(ve))
            return Bid(**bid)

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Get current user's team
        user_doc = db.collection('users').document(current_user['uid']).get()
        if not user_doc.exists or not user_doc.to_dict().get('team_id'):
            raise HTTPException(status_code=400, detail="User not associated with a team")
        
        team_id = user_doc.to_dict()['team_id']
        
        # Get team details
        team_doc = db.collection('teams').document(team_id).get()
        if not team_doc.exists:
            raise HTTPException(status_code=404, detail="Team not found")
        
        team_data = team_doc.to_dict()
        
        # Get categories and current team players for base price validation
        categories_docs = db.collection('categories').where('event_id', '==', bid_data.event_id).stream()
        categories = [Category(**doc.to_dict()) for doc in categories_docs]
        
        team_players_docs = db.collection('players').where('sold_to_team_id', '==', team_id).where('status', '==', 'sold').stream()
        team_players = [doc.to_dict() for doc in team_players_docs]
        
        # Calculate base price obligations
        try:
            from utils.base_price_calculator import (
                calculate_base_price_requirements, 
                calculate_effective_budget, 
                validate_bid_against_obligations,
                get_category_player_count
            )
        except ImportError as e:
            logger.error(f"Failed to import base_price_calculator: {e}")
            # Fallback without base price validation for now
            pass
        
        player_count_by_category = get_category_player_count(team_players, categories)
        base_price_reqs = calculate_base_price_requirements(categories, player_count_by_category)
        budget_info = calculate_effective_budget(team_data['budget'], team_data['spent'], base_price_reqs['total_base_price_obligation'])
        
        # Validate bid against base price obligations
        bid_validation = validate_bid_against_obligations(bid_data.amount, budget_info)
        if not bid_validation['valid']:
            raise HTTPException(status_code=400, detail=bid_validation['reason'])
        
        # Traditional budget check
        if team_data['remaining'] < bid_data.amount:
            raise HTTPException(status_code=400, detail="Insufficient budget")
        
        # Get current auction state
        auction_state_id = f"auction_{bid_data.event_id}"
        state_doc = db.collection('auction_state').document(auction_state_id).get()
        
        if not state_doc.exists:
            raise HTTPException(status_code=400, detail="Auction not started")
        
        current_state = state_doc.to_dict()
        
        # Validate bid amount
        if bid_data.amount <= current_state.get('current_bid', 0):
            raise HTTPException(status_code=400, detail="Bid amount must be higher than current bid")
        
        # Create bid record
        bid_id = str(uuid.uuid4())
        bid_doc = {
            'id': bid_id,
            'player_id': bid_data.player_id,
            'event_id': bid_data.event_id,
            'team_id': team_id,
            'team_name': team_data['name'],
            'amount': bid_data.amount,
            'timestamp': datetime.now(timezone.utc).isoformat()
        }
        
        db.collection('bids').document(bid_id).set(bid_doc)
        
        # Update auction state
        bid_history = current_state.get('bid_history', [])
        bid_history.append(bid_doc)
        
        db.collection('auction_state').document(auction_state_id).update({
            'current_bid': bid_data.amount,
            'current_team_id': team_id,
            'current_team_name': team_data['name'],
            'timer_started_at': datetime.now(timezone.utc).isoformat(),
            'bid_history': bid_history[-10:]  # Keep last 10 bids
        })
        
        return Bid(**bid_doc)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Bid placement error: {e}")
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/bids/finalize/{player_id}")
async def finalize_bid(player_id: str, event_id: str, current_user: dict = Depends(require_event_organizer)):
    """Finalize bid and mark player as sold"""
    try:
        # Check if user owns the event
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only finalize bids for events you created"
            )

        if _USE_POSTGRES and _pg:
            try:
                result = _pg.finalize_bid_atomic(player_id, event_id)
            except ValueError as ve:
                raise HTTPException(status_code=400, detail=str(ve))
            return {"message": result.get("message", "Bid finalized successfully")}

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Get auction state
        auction_state_id = f"auction_{event_id}"
        state_doc = db.collection('auction_state').document(auction_state_id).get()
        
        if not state_doc.exists:
            raise HTTPException(status_code=400, detail="Auction state not found")
        
        state_data = state_doc.to_dict()
        
        if not state_data.get('current_team_id'):
            # Mark as unsold. Mirrors finalize_bid_atomic: clear the
            # block and record last_result so the boards flash UNSOLD.
            player_doc = db.collection('players').document(player_id).get()
            player_data = player_doc.to_dict() if player_doc.exists else {}
            db.collection('players').document(player_id).update({
                'status': PlayerStatus.UNSOLD.value
            })
            db.collection('auction_state').document(auction_state_id).update({
                'current_player_id': None,
                'current_bid': None,
                'current_team_id': None,
                'current_team_name': None,
                'bid_history': [],
                'last_result': _firestore_last_result_unsold(player_id, player_data),
            })
            return {"message": "Player marked as unsold"}

        # Player name/photo feed last_result for the boards.
        player_doc = db.collection('players').document(player_id).get()
        player_data = player_doc.to_dict() if player_doc.exists else {}

        # Update player
        db.collection('players').document(player_id).update({
            'status': PlayerStatus.SOLD.value,
            'sold_to_team_id': state_data['current_team_id'],
            'sold_price': state_data['current_bid']
        })

        # Update team
        team_doc = db.collection('teams').document(state_data['current_team_id']).get()
        team_data = team_doc.to_dict() if team_doc.exists else {}
        if team_doc.exists:
            new_spent = team_data['spent'] + state_data['current_bid']
            new_remaining = team_data['budget'] - new_spent
            new_players_count = team_data['players_count'] + 1

            db.collection('teams').document(state_data['current_team_id']).update({
                'spent': new_spent,
                'remaining': new_remaining,
                'players_count': new_players_count
            })

        # Clear current player from auction state and record the result
        # so the LED board and overlay flash SOLD.
        db.collection('auction_state').document(auction_state_id).update({
            'current_player_id': None,
            'current_bid': None,
            'current_team_id': None,
            'current_team_name': None,
            'bid_history': [],
            'last_result': _firestore_last_result_sold(
                player_id,
                player_data,
                state_data['current_team_id'],
                team_data,
                state_data['current_bid'],
            ),
        })
        
        return {"message": "Bid finalized successfully"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/bids/complete-transaction")
async def complete_bid_transaction(
    transaction_data: dict,
    current_user: dict = Depends(require_super_admin)
):
    """Complete bid transaction in a single optimized call"""
    try:
        player_id = transaction_data.get('player_id')
        team_id = transaction_data.get('team_id')
        amount = transaction_data.get('amount')
        event_id = transaction_data.get('event_id')
        
        if not all([player_id, team_id, amount, event_id]):
            raise HTTPException(status_code=400, detail="Missing required transaction data")

        if _USE_POSTGRES and _pg:
            try:
                result = _pg.sell_player_atomic(
                    player_id=player_id,
                    team_id=team_id,
                    price=int(amount),
                    event_id=event_id,
                )
            except ValueError as ve:
                detail = str(ve)
                code = 404 if "not found" in detail.lower() else 400
                raise HTTPException(status_code=code, detail=detail)
            team_name = result['team']['name']
            return {
                "success": True,
                "message": f"Player sold successfully to {team_name}",
                "player_id": player_id,
                "team_id": team_id,
                "team_name": team_name,
                "final_price": f"₹{int(amount):,}",
                "auction_state": {
                    "current_player_id": None,
                    "status": "in_progress"
                }
            }

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Use Firestore transaction for atomicity
        transaction = db.transaction()
        
        @firestore.transactional
        def update_transaction(transaction):
            # Get player
            player_ref = db.collection('players').document(player_id)
            player_doc = _txn_snapshot(transaction, player_ref)
            if player_doc is None or not player_doc.exists:
                raise HTTPException(status_code=404, detail="Player not found")
            
            # Get team
            team_ref = db.collection('teams').document(team_id)
            team_doc = _txn_snapshot(transaction, team_ref)
            if team_doc is None or not team_doc.exists:
                raise HTTPException(status_code=404, detail="Team not found")
            
            team_data = team_doc.to_dict()
            
            # Validate team has enough budget
            if team_data.get('remaining', 0) < amount:
                raise HTTPException(status_code=400, detail="Team has insufficient budget")
            
            # Update player status
            transaction.update(player_ref, {
                'status': PlayerStatus.SOLD.value,
                'sold_to_team_id': team_id,
                'sold_price': amount
            })
            
            # Update team budget
            new_spent = team_data.get('spent', 0) + amount
            new_remaining = team_data['budget'] - new_spent
            new_players_count = team_data.get('players_count', 0) + 1
            
            transaction.update(team_ref, {
                'spent': new_spent,
                'remaining': new_remaining,
                'players_count': new_players_count
            })
            
            # Clear auction state and record the result so the LED
            # board and overlay flash SOLD (12s last_result window).
            auction_state_id = f"auction_{event_id}"
            auction_ref = db.collection('auction_state').document(auction_state_id)
            transaction.update(auction_ref, {
                'current_player_id': None,
                'current_bid': None,
                'current_team_id': None,
                'current_team_name': None,
                'status': AuctionStatus.IN_PROGRESS.value,
                'bid_history': [],
                'last_result': _firestore_last_result_sold(
                    player_id,
                    player_doc.to_dict(),
                    team_id,
                    team_data,
                    amount,
                ),
            })
            
            return team_data
        
        # Execute transaction
        team_data = update_transaction(transaction)
        
        return {
            "success": True,
            "message": f"Player sold successfully to {team_data['name']}",
            "player_id": player_id,
            "team_id": team_id,
            "team_name": team_data['name'],
            "final_price": f"₹{amount:,}",
            "auction_state": {
                "current_player_id": None,
                "status": "in_progress"
            }
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Transaction error: {str(e)}")
        raise HTTPException(status_code=400, detail=f"Transaction failed: {str(e)}")

@api_router.post("/players/{player_id}/sell")
async def sell_player_directly(
    player_id: str, 
    team_id: str, 
    price: int, 
    event_id: str, 
    current_user: dict = Depends(require_event_organizer)
):
    """Directly sell a player to a team (event organizer only)"""
    try:
        # Check if user owns the event
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only sell players for events you created"
            )

        if _USE_POSTGRES and _pg:
            try:
                result = _pg.sell_player_atomic(
                    player_id=player_id,
                    team_id=team_id,
                    price=price,
                    event_id=event_id,
                )
            except ValueError as ve:
                detail = str(ve)
                code = 404 if "not found" in detail.lower() else 400
                raise HTTPException(status_code=code, detail=detail)
            team_name = result['team']['name']
            return {
                "message": f"Player sold successfully to {team_name} for ₹{price:,}",
                "player_id": player_id,
                "team_id": team_id,
                "team_name": team_name,
                "price": price
            }

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Validate player exists and is available for sale
        player_doc = db.collection('players').document(player_id).get()
        if not player_doc.exists:
            raise HTTPException(status_code=404, detail="Player not found")
        
        player_data = player_doc.to_dict()
        if player_data.get('status') not in [PlayerStatus.AVAILABLE.value, PlayerStatus.CURRENT.value]:
            raise HTTPException(status_code=400, detail="Player not available for sale")
        
        # Validate team exists
        team_doc = db.collection('teams').document(team_id).get()
        if not team_doc.exists:
            raise HTTPException(status_code=404, detail="Team not found")
        
        team_data = team_doc.to_dict()
        
        # Check if team has enough budget
        if team_data.get('remaining', 0) < price:
            raise HTTPException(status_code=400, detail="Team has insufficient budget")
        
        # Update player status
        db.collection('players').document(player_id).update({
            'status': PlayerStatus.SOLD.value,
            'sold_to_team_id': team_id,
            'sold_price': price
        })
        
        # Update team budget
        new_remaining = team_data['remaining'] - price
        db.collection('teams').document(team_id).update({
            'remaining': new_remaining
        })
        
        # Clear auction state if this was the current player
        auction_state_id = f"auction_{event_id}"
        state_doc = db.collection('auction_state').document(auction_state_id).get()
        if state_doc.exists:
            state_data = state_doc.to_dict()
            if state_data.get('current_player_id') == player_id:
                db.collection('auction_state').document(auction_state_id).update({
                    'current_player_id': None,
                    'current_bid': 0,
                    'current_team_id': None,
                    'current_team_name': None,
                    'bid_history': [],
                    'last_result': _firestore_last_result_sold(
                        player_id, player_data, team_id, team_data, price
                    ),
                })
        
        return {
            "message": f"Player sold successfully to {team_data['name']} for ₹{price:,}",
            "player_id": player_id,
            "team_id": team_id,
            "team_name": team_data['name'],
            "price": price
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/players/{player_id}/mark-unsold")
async def mark_player_unsold(
    player_id: str, 
    event_id: str, 
    current_user: dict = Depends(require_super_admin)
):
    """Mark a player as unsold (super admin only)"""
    try:
        if _USE_POSTGRES and _pg:
            try:
                result = _pg.mark_player_unsold_atomic(player_id, event_id)
            except ValueError as ve:
                raise HTTPException(status_code=404, detail=str(ve))
            return {
                "message": f"Player {result['player_name']} marked as unsold",
                "player_id": result['player_id'],
                "player_name": result['player_name']
            }

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Validate player exists
        player_doc = db.collection('players').document(player_id).get()
        if not player_doc.exists:
            raise HTTPException(status_code=404, detail="Player not found")
        
        player_data = player_doc.to_dict()
        
        # Update player status to unsold
        db.collection('players').document(player_id).update({
            'status': PlayerStatus.UNSOLD.value
        })
        
        # Clear auction state if this was the current player
        auction_state_id = f"auction_{event_id}"
        state_doc = db.collection('auction_state').document(auction_state_id).get()
        if state_doc.exists:
            state_data = state_doc.to_dict()
            if state_data.get('current_player_id') == player_id:
                db.collection('auction_state').document(auction_state_id).update({
                    'current_player_id': None,
                    'current_bid': 0,
                    'current_team_id': None,
                    'current_team_name': None,
                    'bid_history': [],
                    'last_result': _firestore_last_result_unsold(player_id, player_data),
                })
        
        return {
            "message": f"Player {player_data['name']} marked as unsold",
            "player_id": player_id,
            "player_name": player_data['name']
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/players/{player_id}/make-available")
async def make_player_available(player_id: str, current_user: dict = Depends(require_event_organizer)):
    """Make an unsold, on_hold, or current player available for auction again"""
    try:
        allowed_from = {
            PlayerStatus.UNSOLD.value,
            PlayerStatus.CURRENT.value,
            PlayerStatus.ON_HOLD.value,
        }
        if _USE_POSTGRES and _pg:
            player_data = _pg.get_player(player_id)
            if not player_data:
                raise HTTPException(status_code=404, detail="Player not found")
            category_data = _pg.get_category(player_data['category_id'])
            if not category_data:
                raise HTTPException(status_code=404, detail="Category not found")
            if not await check_event_ownership(category_data['event_id'], current_user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You can only modify players for events you created"
                )
            if player_data.get('status') not in allowed_from:
                raise HTTPException(
                    status_code=400,
                    detail="Player must be unsold, on hold, or current to make available",
                )
            _pg.update_player(player_id, {'status': PlayerStatus.AVAILABLE.value})
            return {"message": f"Player {player_data['name']} made available for auction"}

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Get player document
        player_doc = db.collection('players').document(player_id).get()
        if not player_doc.exists:
            raise HTTPException(status_code=404, detail="Player not found")
        
        player_data = player_doc.to_dict()
        
        # Get category to check event ownership
        category_doc = db.collection('categories').document(player_data['category_id']).get()
        if not category_doc.exists:
            raise HTTPException(status_code=404, detail="Category not found")
        
        category_data = category_doc.to_dict()
        
        # Check if user owns the event
        if not await check_event_ownership(category_data['event_id'], current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only modify players for events you created"
            )
        
        if player_data.get('status') not in allowed_from:
            raise HTTPException(
                status_code=400,
                detail="Player must be unsold, on hold, or current to make available",
            )
        
        # Update player status to available
        db.collection('players').document(player_id).update({
            'status': PlayerStatus.AVAILABLE.value
        })
        
        return {"message": f"Player {player_data['name']} made available for auction"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/auctions/{event_id}/make-all-unsold-available")
async def make_all_unsold_available(event_id: str, current_user: dict = Depends(require_event_organizer)):
    """Make all unsold players in an auction available for auction again"""
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only modify players for events you created"
            )

        if _USE_POSTGRES and _pg:
            updated_count = _pg.make_unsold_available(event_id)
            return {
                "message": f"Made {updated_count} unsold players available for auction",
                "updated_count": updated_count,
            }

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Get all players for the event through categories
        categories = db.collection('categories').where('event_id', '==', event_id).stream()
        category_ids = [cat.id for cat in categories]
        
        if not category_ids:
            return {"message": "No categories found for this event", "updated_count": 0}
        
        # Get all unsold players in these categories
        updated_count = 0
        for category_id in category_ids:
            players = db.collection('players').where('category_id', '==', category_id).where('status', '==', PlayerStatus.UNSOLD.value).stream()
            
            for player in players:
                db.collection('players').document(player.id).update({
                    'status': PlayerStatus.AVAILABLE.value
                })
                updated_count += 1
        
        return {"message": f"Made {updated_count} unsold players available for auction", "updated_count": updated_count}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/auctions/{event_id}/fix-current-players")
async def fix_current_players(event_id: str, current_user: dict = Depends(require_super_admin)):
    """Fix multiple CURRENT players by resetting all to AVAILABLE except the one in auction state"""
    try:
        if _USE_POSTGRES and _pg:
            state = _pg.get_auction_state(event_id)
            actual_current_player_id = state.get('current_player_id') if state else None
            fixed_count = _pg.clear_current_players(event_id, except_player_id=actual_current_player_id)
            return {
                "message": f"Fixed {fixed_count} players with incorrect CURRENT status",
                "fixed_count": fixed_count,
                "actual_current_player": actual_current_player_id
            }

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Get auction state to find the actual current player
        auction_state_id = f"auction_{event_id}"
        state_doc = db.collection('auction_state').document(auction_state_id).get()
        actual_current_player_id = None
        
        if state_doc.exists:
            state_data = state_doc.to_dict()
            actual_current_player_id = state_data.get('current_player_id')
        
        # Get all players for the event through categories
        categories = db.collection('categories').where('event_id', '==', event_id).stream()
        category_ids = [cat.id for cat in categories]
        
        if not category_ids:
            return {"message": "No categories found for this event", "fixed_count": 0}
        
        # Find all players with CURRENT status
        fixed_count = 0
        for category_id in category_ids:
            current_players = db.collection('players').where('category_id', '==', category_id).where('status', '==', PlayerStatus.CURRENT.value).stream()
            
            for current_player_doc in current_players:
                player_id = current_player_doc.id
                
                # If this is not the actual current player, reset to available
                if player_id != actual_current_player_id:
                    db.collection('players').document(player_id).update({
                        'status': PlayerStatus.AVAILABLE.value
                    })
                    fixed_count += 1
        
        return {
            "message": f"Fixed {fixed_count} players with incorrect CURRENT status",
            "fixed_count": fixed_count,
            "actual_current_player": actual_current_player_id
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/players/{player_id}/release")
async def release_player_from_team(player_id: str, current_user: dict = Depends(require_event_organizer)):
    """Release a sold player from their team back to auction"""
    try:
        if _USE_POSTGRES and _pg:
            player_data = _pg.get_player(player_id)
            if not player_data:
                raise HTTPException(status_code=404, detail="Player not found")
            category_data = _pg.get_category(player_data['category_id'])
            if not category_data:
                raise HTTPException(status_code=404, detail="Category not found")
            if not await check_event_ownership(category_data['event_id'], current_user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You can only release players for events you created"
                )
            try:
                result = _pg.release_player_atomic(player_id)
            except ValueError as ve:
                raise HTTPException(status_code=400, detail=str(ve))
            return {
                "message": f"Player {result['player_name']} released from {result['released_from_team']} successfully",
                **result,
            }

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Get player document
        player_doc = db.collection('players').document(player_id).get()
        if not player_doc.exists:
            raise HTTPException(status_code=404, detail="Player not found")
        
        player_data = player_doc.to_dict()
        
        # Get category to check event ownership
        category_doc = db.collection('categories').document(player_data['category_id']).get()
        if not category_doc.exists:
            raise HTTPException(status_code=404, detail="Category not found")
        
        category_data = category_doc.to_dict()
        
        # Check if user owns the event
        if not await check_event_ownership(category_data['event_id'], current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only release players for events you created"
            )
        
        # Check if player is sold
        if player_data.get('status') != PlayerStatus.SOLD.value:
            raise HTTPException(status_code=400, detail="Player is not sold to any team")
        
        # Get the team details before releasing
        team_id = player_data.get('sold_to_team_id')
        sold_price = player_data.get('sold_price', 0)
        
        if not team_id:
            raise HTTPException(status_code=400, detail="Player has no associated team")
        
        # Get team document
        team_doc = db.collection('teams').document(team_id).get()
        if not team_doc.exists:
            raise HTTPException(status_code=404, detail="Team not found")
        
        team_data = team_doc.to_dict()
        team_name = team_data.get('name', 'Unknown Team')
        
        # Update player status to available and clear team association
        db.collection('players').document(player_id).update({
            'status': PlayerStatus.AVAILABLE.value,
            'sold_to_team_id': None,
            'sold_price': None
        })
        
        # Update team budget - refund the amount and decrease player count
        new_spent = max(0, team_data.get('spent', 0) - sold_price)
        new_remaining = team_data.get('budget', 0) - new_spent
        new_players_count = max(0, team_data.get('players_count', 0) - 1)
        
        db.collection('teams').document(team_id).update({
            'spent': new_spent,
            'remaining': new_remaining,
            'players_count': new_players_count
        })
        
        return {
            "message": f"Player {player_data['name']} released from {team_name} successfully",
            "player_id": player_id,
            "player_name": player_data['name'],
            "released_from_team": team_name,
            "refunded_amount": sold_price
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

# ============= SPONSOR ROUTES =============

@api_router.post("/sponsors", response_model=Sponsor)
async def create_sponsor(sponsor_data: SponsorCreate, current_user: dict = Depends(require_event_organizer)):
    """Create a new sponsor — event organizers for their events, super admin any event"""
    try:
        if not await check_event_ownership(sponsor_data.event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only add sponsors for events you created",
            )
        sponsor_id = str(uuid.uuid4())
        sponsor_doc = {
            'id': sponsor_id,
            'name': sponsor_data.name,
            'description': sponsor_data.description,
            'logo_url': sponsor_data.logo_url,
            'website': sponsor_data.website,
            'contact_email': sponsor_data.contact_email,
            'contact_phone': sponsor_data.contact_phone,
            'address': sponsor_data.address,
            'sponsorship_amount': sponsor_data.sponsorship_amount,
            'tier': sponsor_data.tier,
            'is_active': sponsor_data.is_active,
            'event_id': sponsor_data.event_id,
            'created_at': datetime.now(timezone.utc).isoformat()
        }

        if _USE_POSTGRES and _pg:
            return Sponsor(**_pg.create_sponsor(sponsor_doc))
        
        if db:
            db.collection('sponsors').document(sponsor_id).set(sponsor_doc)
        
        return Sponsor(**sponsor_doc)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/sponsors/event/{event_id}", response_model=List[Sponsor])
async def get_event_sponsors(event_id: str):
    """Get all sponsors for an event"""
    try:
        if _USE_POSTGRES and _pg:
            return [Sponsor(**s) for s in _pg.list_sponsors(event_id)]

        if not db:
            return []
        
        sponsors = db.collection('sponsors').where('event_id', '==', event_id).stream()
        return [Sponsor(**sponsor.to_dict()) for sponsor in sponsors]
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/sponsors/{sponsor_id}", response_model=Sponsor)
async def get_sponsor(sponsor_id: str):
    """Get sponsor by ID"""
    try:
        if _USE_POSTGRES and _pg:
            data = _pg.get_sponsor(sponsor_id)
            if not data:
                raise HTTPException(status_code=404, detail="Sponsor not found")
            return Sponsor(**data)

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        sponsor_doc = db.collection('sponsors').document(sponsor_id).get()
        if not sponsor_doc.exists:
            raise HTTPException(status_code=404, detail="Sponsor not found")
        
        return Sponsor(**sponsor_doc.to_dict())
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.put("/sponsors/{sponsor_id}", response_model=Sponsor)
async def update_sponsor(sponsor_id: str, sponsor_data: SponsorCreate, current_user: dict = Depends(require_event_organizer)):
    """Update a sponsor — event owner only"""
    try:
        if not await check_event_ownership(sponsor_data.event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only update sponsors for events you created",
            )
        updated_data = {
            'name': sponsor_data.name,
            'description': sponsor_data.description,
            'logo_url': sponsor_data.logo_url,
            'website': sponsor_data.website,
            'contact_email': sponsor_data.contact_email,
            'contact_phone': sponsor_data.contact_phone,
            'address': sponsor_data.address,
            'sponsorship_amount': sponsor_data.sponsorship_amount,
            'tier': sponsor_data.tier,
            'is_active': sponsor_data.is_active,
            'event_id': sponsor_data.event_id
        }

        if _USE_POSTGRES and _pg:
            try:
                existing = _pg.get_sponsor(sponsor_id)
                if not existing:
                    raise HTTPException(status_code=404, detail="Sponsor not found")
                if existing.get('event_id') and existing['event_id'] != sponsor_data.event_id:
                    if not await check_event_ownership(existing['event_id'], current_user):
                        raise HTTPException(status_code=403, detail="Not allowed")
                return Sponsor(**_pg.update_sponsor(sponsor_id, updated_data))
            except ValueError:
                raise HTTPException(status_code=404, detail="Sponsor not found")

        if not db:
            raise HTTPException(status_code=500, detail="Database not available")
        
        # Check if sponsor exists
        sponsor_doc = db.collection('sponsors').document(sponsor_id).get()
        if not sponsor_doc.exists:
            raise HTTPException(status_code=404, detail="Sponsor not found")
        
        db.collection('sponsors').document(sponsor_id).update(updated_data)
        
        # Get updated sponsor
        updated_doc = db.collection('sponsors').document(sponsor_id).get()
        return Sponsor(**updated_doc.to_dict())
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.delete("/sponsors/{sponsor_id}")
async def delete_sponsor(sponsor_id: str, current_user: dict = Depends(require_event_organizer)):
    """Delete a sponsor — event owner only"""
    try:
        if _USE_POSTGRES and _pg:
            try:
                existing = _pg.get_sponsor(sponsor_id)
                if not existing:
                    raise HTTPException(status_code=404, detail="Sponsor not found")
                if not await check_event_ownership(existing['event_id'], current_user):
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="You can only delete sponsors for events you created",
                    )
                _pg.delete_sponsor(sponsor_id)
            except ValueError:
                raise HTTPException(status_code=404, detail="Sponsor not found")
            return {"message": "Sponsor deleted successfully"}

        if not db:
            raise HTTPException(status_code=500, detail="Database not available")
        
        # Check if sponsor exists
        sponsor_doc = db.collection('sponsors').document(sponsor_id).get()
        if not sponsor_doc.exists:
            raise HTTPException(status_code=404, detail="Sponsor not found")
        existing = sponsor_doc.to_dict()
        if not await check_event_ownership(existing.get('event_id'), current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only delete sponsors for events you created",
            )
        
        # Delete the sponsor
        db.collection('sponsors').document(sponsor_id).delete()
        
        return {"message": "Sponsor deleted successfully"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

# --- Match schedule generator (issue #77) ---
# Deterministic generator in app.schedule: the organiser enters the
# tournament conditions and gets a day-by-day fixture list. No LLM —
# the ticket permits AI but does not require it, and a deterministic
# generator satisfies the acceptance criteria without LLM cost,
# latency or hallucination risk. The generated schedule is validated
# against the conditions before it is returned or saved.

@api_router.post("/events/{event_id}/schedule/generate", response_model=GeneratedSchedule)
async def generate_event_schedule(event_id: str, conditions: ScheduleConditions, current_user: dict = Depends(require_event_organizer)):
    """Generate a match schedule from tournament conditions — preview only, not saved"""
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only generate a schedule for events you created",
            )
        try:
            schedule = _generate_schedule(conditions.model_dump())
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        return GeneratedSchedule(**schedule)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/events/{event_id}/schedule/interpret", response_model=InterpretScheduleResponse)
async def interpret_event_schedule(event_id: str, payload: InterpretScheduleRequest, current_user: dict = Depends(require_event_organizer)):
    """Interpret a free-text tournament description into schedule conditions.

    AI only — it returns the conditions for the organiser to review and
    correct in the form. It does not generate or save a schedule; the
    deterministic generate endpoint does that, and validates the
    schedule against the conditions.
    """
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only interpret a schedule for events you created",
            )
        try:
            conditions = _interpret_conditions(payload.text)
        except _AINotConfiguredError as e:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e))
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        return InterpretScheduleResponse(conditions=ScheduleConditions(**conditions))
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/events/{event_id}/schedule/generate-ai", response_model=GenerateAIScheduleResponse)
async def generate_ai_event_schedule(event_id: str, conditions: ScheduleConditions, current_user: dict = Depends(require_event_organizer)):
    """Generate a match schedule with the AI (issue #79) — preview only, not saved.

    Hybrid: Groq generates the full schedule (with start/end times
    and rest-aware ordering), the deterministic validator checks it,
    a failed validation is fed back to the AI once, and if it still
    fails the deterministic generator is the fallback — an invalid
    schedule is never returned. The response names which generator
    produced the schedule. Without GROQ_API_KEY this fails with a
    clear "not configured" error; the deterministic generate endpoint
    keeps working with no key.
    """
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only generate a schedule for events you created",
            )
        try:
            schedule, generated_by, notes = _generate_schedule_ai_or_fallback(
                conditions.model_dump()
            )
        except _AINotConfiguredError as e:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e))
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        return GenerateAIScheduleResponse(
            schedule=GeneratedSchedule(**schedule),
            generated_by=generated_by,
            notes=notes,
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

def _persist_event_schedule(event_id: str, conditions: dict, schedule: dict) -> dict:
    """Upsert the event's saved schedule on whichever backend is live.

    One record per event, identical shape on both: Postgres
    event_schedules row (JSONB conditions/schedule) or the Firestore
    event_schedules/{event_id} document.
    """
    if _USE_POSTGRES and _pg:
        return _pg.save_event_schedule(event_id, conditions, schedule)

    if not db:
        raise HTTPException(status_code=500, detail="Database not available")

    now = datetime.now(timezone.utc).isoformat()
    doc = {
        'id': str(uuid.uuid4()),
        'event_id': event_id,
        'conditions': conditions,
        'schedule': schedule,
        'created_at': now,
        'updated_at': now,
    }
    existing = db.collection('event_schedules').document(event_id).get()
    if existing.exists:
        doc['id'] = existing.to_dict().get('id', doc['id'])
        doc['created_at'] = existing.to_dict().get('created_at', now)
    db.collection('event_schedules').document(event_id).set(doc)
    return doc

@api_router.post("/events/{event_id}/schedule", response_model=EventSchedule)
async def save_event_schedule(event_id: str, payload: SaveScheduleRequest, current_user: dict = Depends(require_event_organizer)):
    """Save a generated schedule for an event — replaces any saved schedule.

    The submitted schedule is re-validated against its conditions
    before saving, so a schedule that was not generated from these
    conditions is refused. Organiser hand-edits go through the PUT
    endpoint below instead.
    """
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only save a schedule for events you created",
            )
        conditions = payload.conditions.model_dump()
        schedule = payload.schedule.model_dump()
        try:
            _validate_schedule(conditions, schedule)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=f"Schedule does not match its conditions: {e}")
        return EventSchedule(**_persist_event_schedule(event_id, conditions, schedule))
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.put("/events/{event_id}/schedule", response_model=EventSchedule)
async def update_event_schedule(event_id: str, payload: UpdateScheduleRequest, current_user: dict = Depends(require_event_organizer)):
    """Save an organiser-edited schedule — replaces any saved schedule.

    Fixtures may diverge from the generation conditions (day, date,
    times, teams, group, venue, added/removed fixtures). Structural
    problems (a team playing itself, invalid date/time, missing
    fields) are refused with 400; breaches of the soft conditions
    (daily cap, rest, round-robin completeness, ...) are returned as
    `warnings` and never block the save.

    If matches were already generated from the previous schedule, the
    response flags `matches_out_of_sync` — the matches themselves are
    never rewritten here; the organiser regenerates them (force) from
    the matches board when ready.
    """
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only edit a schedule for events you created",
            )
        try:
            schedule, warnings = _prepare_edited_schedule(
                payload.conditions.model_dump(), payload.schedule.model_dump()
            )
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        # Counted before saving; _list_tournament_matches is defined
        # with the tournament endpoints below and resolved at call time.
        matches_count = len(_list_tournament_matches(event_id))
        saved = _persist_event_schedule(event_id, schedule["conditions"], schedule)
        return EventSchedule(
            **saved,
            warnings=warnings,
            matches_out_of_sync=matches_count > 0,
            matches_count=matches_count,
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/events/{event_id}/schedule", response_model=EventSchedule)
async def get_event_schedule(event_id: str, current_user: dict = Depends(require_event_organizer)):
    """Get the saved schedule for an event"""
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only view the schedule for events you created",
            )

        if _USE_POSTGRES and _pg:
            data = _pg.get_event_schedule(event_id)
            if not data:
                raise HTTPException(status_code=404, detail="Schedule not found")
            return EventSchedule(**data)

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")

        doc = db.collection('event_schedules').document(event_id).get()
        if not doc.exists:
            raise HTTPException(status_code=404, detail="Schedule not found")
        return EventSchedule(**doc.to_dict())
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.delete("/events/{event_id}/schedule")
async def delete_event_schedule(event_id: str, current_user: dict = Depends(require_event_organizer)):
    """Delete the saved schedule for an event"""
    try:
        if not await check_event_ownership(event_id, current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only delete the schedule for events you created",
            )

        if _USE_POSTGRES and _pg:
            try:
                _pg.delete_event_schedule(event_id)
            except ValueError:
                raise HTTPException(status_code=404, detail="Schedule not found")
            return {"message": "Schedule deleted successfully"}

        if not db:
            raise HTTPException(status_code=500, detail="Database not available")

        doc = db.collection('event_schedules').document(event_id).get()
        if not doc.exists:
            raise HTTPException(status_code=404, detail="Schedule not found")
        db.collection('event_schedules').document(event_id).delete()
        return {"message": "Schedule deleted successfully"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


# --- Tournament conduction (KGRA modules) ---
# Matches generated from the saved schedule, per-match digital
# checklist, toss / playing XIs, result entry + points table, public
# tournament page, result-photo parsing, and prepared (gated)
# notification templates. Pure logic lives in app.tournament; match
# records are document-shaped and identical on both backends
# (Postgres JSONB `data` / Firestore `tournament_matches` documents).
# Notifications are PREPARATION ONLY: status is always "gated" and
# there is no sending code path — WhatsApp sending needs the user's
# explicit approval, and the sender is at its free-plan limit until
# 4 Jan 2027.

def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _tournament_actor(current_user: dict) -> str:
    return (
        current_user.get("display_name")
        or current_user.get("email")
        or current_user.get("uid")
        or "organiser"
    )


async def _require_tournament_owner(event_id: str, current_user: dict) -> None:
    if not await check_event_ownership(event_id, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only manage the tournament for events you created",
        )


def _tournament_db_or_503() -> None:
    if not (_USE_POSTGRES and _pg) and not db:
        raise HTTPException(status_code=503, detail="Database not available")


def _load_saved_schedule_doc(event_id: str):
    if _USE_POSTGRES and _pg:
        return _pg.get_event_schedule(event_id)
    if not db:
        return None
    doc = db.collection('event_schedules').document(event_id).get()
    return doc.to_dict() if doc.exists else None


def _load_event_teams(event_id: str) -> list:
    if _USE_POSTGRES and _pg:
        return _pg.list_teams(event_id)
    if not db:
        return []
    return [
        doc.to_dict()
        for doc in db.collection('teams').where('event_id', '==', event_id).stream()
    ]


def _list_tournament_matches(event_id: str) -> list:
    if _USE_POSTGRES and _pg:
        matches = _pg.list_tournament_matches(event_id)
    elif db:
        matches = [
            doc.to_dict()
            for doc in db.collection('tournament_matches')
            .where('event_id', '==', event_id)
            .stream()
        ]
    else:
        matches = []
    matches = copy.deepcopy(matches)
    matches.sort(key=lambda m: m.get('match_number') or 0)
    return matches


def _load_tournament_match(event_id: str, match_id: str):
    if _USE_POSTGRES and _pg:
        match = _pg.get_tournament_match(event_id, match_id)
    elif db:
        doc = db.collection('tournament_matches').document(match_id).get()
        match = doc.to_dict() if doc.exists else None
        if match and match.get('event_id') != event_id:
            match = None
    else:
        match = None
    return copy.deepcopy(match) if match else None


def _load_tournament_match_or_404(event_id: str, match_id: str) -> dict:
    match = _load_tournament_match(event_id, match_id)
    if not match:
        raise HTTPException(status_code=404, detail="Match not found")
    return match


def _save_tournament_match(match: dict) -> dict:
    match['updated_at'] = _now_iso()
    if _USE_POSTGRES and _pg:
        return _pg.save_tournament_match(match)
    _tournament_db_or_503()
    db.collection('tournament_matches').document(match['id']).set(match)
    return match


def _replace_tournament_matches(event_id: str, matches: list) -> list:
    if _USE_POSTGRES and _pg:
        return _pg.replace_tournament_matches(event_id, matches)
    _tournament_db_or_503()
    # Grants point at match ids that are about to stop existing.
    for collection in (
        'tournament_notifications',
        'tournament_matches',
        'tournament_official_access_grants',
    ):
        for doc in db.collection(collection).where('event_id', '==', event_id).stream():
            db.collection(collection).document(doc.id).delete()
    for match in matches:
        db.collection('tournament_matches').document(match['id']).set(match)
    return matches


def _load_checklist_template(event_id: str) -> list:
    if _USE_POSTGRES and _pg:
        items = _pg.get_checklist_template(event_id)
    elif db:
        doc = db.collection('tournament_checklist_templates').document(event_id).get()
        items = doc.to_dict().get('items') if doc.exists else None
    else:
        items = None
    if items:
        return copy.deepcopy(items)
    return _tournament.default_checklist_template()


def _save_checklist_template(event_id: str, items: list) -> list:
    if _USE_POSTGRES and _pg:
        return _pg.save_checklist_template(event_id, items)
    _tournament_db_or_503()
    now = _now_iso()
    existing = db.collection('tournament_checklist_templates').document(event_id).get()
    doc = {
        'id': existing.to_dict().get('id') if existing.exists else str(uuid.uuid4()),
        'event_id': event_id,
        'items': items,
        'created_at': existing.to_dict().get('created_at', now) if existing.exists else now,
        'updated_at': now,
    }
    db.collection('tournament_checklist_templates').document(event_id).set(doc)
    return items


def _list_tournament_notifications(event_id: str) -> list:
    if _USE_POSTGRES and _pg:
        notifications = _pg.list_tournament_notifications(event_id)
    elif db:
        notifications = [
            doc.to_dict()
            for doc in db.collection('tournament_notifications')
            .where('event_id', '==', event_id)
            .stream()
        ]
    else:
        notifications = []
    notifications = copy.deepcopy(notifications)
    notifications.sort(
        key=lambda n: (n.get('match_number') or 0, n.get('created_at') or '', n.get('kind') or '')
    )
    return notifications


def _save_tournament_notifications(event_id: str, notifications: list) -> None:
    """Store prepared notification templates. PREPARATION ONLY —
    status stays "gated"; nothing here (or anywhere) sends them."""
    if _USE_POSTGRES and _pg:
        _pg.save_tournament_notifications(event_id, notifications)
        return
    _tournament_db_or_503()
    for notif in notifications:
        ref = db.collection('tournament_notifications').document(notif['id'])
        existing = ref.get()
        record = dict(notif)
        record['event_id'] = event_id
        if existing.exists:
            record['created_at'] = existing.to_dict().get(
                'created_at', notif.get('created_at')
            )
        ref.set(record)


# --- Official access grants (private link + PIN, no account) ---
# One grant per official assignment (one match, one role). Storage
# mirrors matches: Postgres JSONB row / Firestore document, same
# shape. Only hashes are stored; the plaintext link token and PIN
# exist exactly once, in the creation response, for the organiser
# to copy and share himself. Nothing is sent to anyone.

def _list_official_grants(event_id: str, match_id: str) -> list:
    if _USE_POSTGRES and _pg:
        grants = _pg.list_official_access_grants(event_id, match_id)
    elif db:
        grants = [
            doc.to_dict()
            for doc in db.collection('tournament_official_access_grants')
            .where('event_id', '==', event_id)
            .where('match_id', '==', match_id)
            .stream()
        ]
    else:
        grants = []
    return copy.deepcopy(grants)


def _save_official_grant(grant: dict) -> dict:
    grant['updated_at'] = _now_iso()
    if _USE_POSTGRES and _pg:
        return _pg.save_official_access_grant(grant)
    _tournament_db_or_503()
    db.collection('tournament_official_access_grants').document(grant['id']).set(grant)
    return grant


def _grant_by_token(token: str):
    token_hash = _official_access.hash_token(token)
    if _USE_POSTGRES and _pg:
        grant = _pg.get_official_access_grant_by_token_hash(token_hash)
    elif db:
        grant = None
        for doc in (
            db.collection('tournament_official_access_grants')
            .where('token_hash', '==', token_hash)
            .limit(1)
            .stream()
        ):
            grant = doc.to_dict()
            break
    else:
        grant = None
    return copy.deepcopy(grant) if grant else None


def _revoke_active_grants(event_id: str, match_id: str, role: str = None) -> int:
    now = datetime.now(timezone.utc)
    revoked = 0
    for grant in _list_official_grants(event_id, match_id):
        if grant.get('status') != 'active':
            continue
        if role is not None and grant.get('role') != role:
            continue
        _official_access.revoke_grant(grant, now)
        _save_official_grant(grant)
        revoked += 1
    return revoked


def _require_official_grant(token: str):
    """(grant, match) for a live link, else a plain refusal.

    Unknown token 404; revoked/expired 410 with no match data — the
    official just sees that the link no longer works.
    """
    grant = _grant_by_token(token)
    if not grant:
        raise HTTPException(status_code=404, detail="This official link is not valid")
    match = _load_tournament_match(grant['event_id'], grant['match_id'])
    state = _official_access.grant_state(
        grant, match, datetime.now(timezone.utc)
    )
    if state != 'active' or not match:
        raise HTTPException(
            status_code=410,
            detail="This official link has expired or been revoked — ask the organiser for a new one",
        )
    return grant, match


def _require_official_session(token: str, request: Request):
    """(grant, match, actor) — server-side scope for every official
    action: the grant's one match, nothing else."""
    grant, match = _require_official_grant(token)
    session = request.headers.get('x-official-session')
    if not _official_access.session_valid(
        grant, session, datetime.now(timezone.utc)
    ):
        raise HTTPException(
            status_code=401, detail="Enter your PIN to continue"
        )
    grant['last_used_at'] = _now_iso()
    _save_official_grant(grant)
    actor = _official_access.actor_label(
        grant.get('official_name') or '', grant.get('role') or ''
    )
    return grant, match, actor


def _load_squad(event_id: str, team_id, team_name):
    """Auction squad for the XI picker; None = free-text fallback."""
    if not team_id:
        team_id = _tournament.resolve_team_id(team_name, _load_event_teams(event_id))
    if not team_id:
        return None
    if _USE_POSTGRES and _pg:
        players = _pg.list_players_for_team(team_id)
    elif db:
        players = [
            doc.to_dict()
            for doc in db.collection('players')
            .where('sold_to_team_id', '==', team_id)
            .stream()
        ]
    else:
        return None
    return [
        {
            'id': p.get('id'),
            'name': p.get('name'),
            'position': p.get('position'),
        }
        for p in players
        if p.get('name')
    ]


def _official_match_payload(grant: dict, match: dict) -> dict:
    return {
        'match': match,
        'actor': {
            'name': grant.get('official_name'),
            'role': grant.get('role'),
            'role_label': _official_access.role_label(grant.get('role') or ''),
            'label': _official_access.actor_label(
                grant.get('official_name') or '', grant.get('role') or ''
            ),
        },
        'squads': {
            'team_a': _load_squad(match['event_id'], match.get('team_a_id'), match.get('team_a')),
            'team_b': _load_squad(match['event_id'], match.get('team_b_id'), match.get('team_b')),
        },
    }


def _refresh_official_reminder_with_link(match: dict, grant: dict, token: str) -> None:
    """Prepared (gated) official reminder carries this official's
    access link. PREPARATION ONLY — nothing sends; the organiser
    copies and shares the link + PIN himself. The PIN is never put
    in the reminder."""
    frontend = os.getenv('FRONTEND_URL', 'https://thepowerauction.com').rstrip('/')
    label = _official_access.role_label(grant.get('role') or '')
    prefix = f"Access link for {grant.get('official_name')} ({label}):"
    line = f"{prefix} {frontend}/official/{token} (PIN shared separately)"
    existing = next(
        (
            n
            for n in _list_tournament_notifications(match['event_id'])
            if n.get('kind') == 'official_reminder'
            and n.get('match_id') == match['id']
        ),
        None,
    )
    if existing:
        kept = [
            ln
            for ln in (existing.get('message') or '').split('\n')
            if not ln.startswith(prefix)
        ]
        existing['message'] = '\n'.join(kept + [line])
        existing.pop('event_id', None)
        _save_tournament_notifications(match['event_id'], [existing])
    else:
        notif = _tournament.official_reminder_notification(match, _now_iso())
        notif['message'] = notif['message'] + '\n' + line
        _save_tournament_notifications(match['event_id'], [notif])


# --- Match action cores, shared by organiser and official endpoints.
# `actor` is the audit attribution stamped on the record: the
# organiser's name, or "Name — Role" for an official grant.

def _do_record_toss(event_id: str, match: dict, winner: str, decision: str, actor: str) -> dict:
    if decision not in ("bat", "bowl"):
        raise HTTPException(status_code=400, detail="decision must be 'bat' or 'bowl'")
    if winner not in (match.get('team_a'), match.get('team_b')):
        raise HTTPException(
            status_code=400,
            detail=f"Toss winner must be {match.get('team_a')} or {match.get('team_b')}",
        )
    if match.get('status') not in ('scheduled', 'toss'):
        raise HTTPException(
            status_code=409,
            detail=f"Toss cannot be recorded while the match is '{match.get('status')}'",
        )
    now = _now_iso()
    match['toss'] = {
        "winner": winner,
        "decision": decision,
        "recorded_by": actor,
        "recorded_at": now,
    }
    match['status'] = 'toss'
    _tournament.tick_checklist_item(match, 'toss_done', actor, now)
    saved = _save_tournament_match(match)
    _save_tournament_notifications(
        event_id, [_tournament.toss_notification(saved, _now_iso())]
    )
    return saved


def _do_set_playing_xi(match: dict, side: str, players_in: list, locked: bool, actor: str) -> dict:
    if side not in ("team_a", "team_b"):
        raise HTTPException(status_code=400, detail="side must be 'team_a' or 'team_b'")
    if match.get('closed_at') or match.get('status') in ('completed', 'abandoned'):
        raise HTTPException(status_code=409, detail="This match is finished")
    players = []
    for player in players_in:
        name = (player.get("name") or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Every player needs a name")
        players.append({"id": player.get("id"), "name": name})
    now = _now_iso()
    xi = match.get('playing_xi') or {
        "team_a": {"players": [], "locked": False, "locked_by": None, "locked_at": None},
        "team_b": {"players": [], "locked": False, "locked_by": None, "locked_at": None},
    }
    xi[side] = {
        "players": players,
        "locked": bool(locked),
        "locked_by": actor if locked else None,
        "locked_at": now if locked else None,
    }
    match['playing_xi'] = xi
    if xi['team_a'].get('locked') and xi['team_b'].get('locked'):
        _tournament.tick_checklist_item(match, 'playing_xis_locked', actor, now)
    else:
        _tournament.untick_checklist_item(match, 'playing_xis_locked')
    return _save_tournament_match(match)


def _do_tick_checklist(match: dict, item_key: str, actor: str, note=None) -> dict:
    if not _tournament.tick_checklist_item(
        match, item_key, actor, _now_iso(), note=note
    ):
        raise HTTPException(status_code=404, detail=f"Checklist item '{item_key}' not found")
    return _save_tournament_match(match)


def _do_untick_checklist(match: dict, item_key: str) -> dict:
    if not _tournament.untick_checklist_item(match, item_key):
        raise HTTPException(status_code=404, detail=f"Checklist item '{item_key}' not found")
    return _save_tournament_match(match)


def _do_record_result(event_id: str, match: dict, payload, actor: str) -> dict:
    if match.get('closed_at'):
        raise HTTPException(status_code=409, detail="This match is closed")
    if match.get('status') == 'abandoned':
        raise HTTPException(status_code=409, detail="This match was abandoned")
    try:
        innings, result = _tournament.compute_result(
            match,
            [entry.model_dump() for entry in payload.innings],
            outcome=payload.outcome,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    match['innings'] = innings
    match['result'] = result
    match['status'] = 'completed'
    fields = payload.model_fields_set
    if 'man_of_match' in fields:
        match['man_of_match'] = payload.man_of_match
    if 'top_batter' in fields:
        match['top_batter'] = payload.top_batter.model_dump() if payload.top_batter else None
    if 'top_bowler' in fields:
        match['top_bowler'] = payload.top_bowler.model_dump() if payload.top_bowler else None
    if 'result_photo_url' in fields and payload.result_photo_url:
        match['result_photo_url'] = payload.result_photo_url
    now = _now_iso()
    match['result_entered_by'] = actor
    match['result_entered_at'] = now
    _tournament.tick_checklist_item(match, 'result_entered', actor, now)
    if match.get('man_of_match'):
        _tournament.tick_checklist_item(match, 'man_of_match_recorded', actor, now)
    saved = _save_tournament_match(match)
    _save_tournament_notifications(
        event_id, [_tournament.result_notification(saved, _now_iso())]
    )
    return saved


def _do_close_match(match: dict, actor: str) -> dict:
    if match.get('closed_at'):
        return match
    remaining = _tournament.remaining_checklist_items(match)
    if remaining:
        raise HTTPException(
            status_code=409,
            detail={
                "message": "Match cannot close until every checklist item is ticked",
                "remaining": [
                    {
                        "key": item.get('key'),
                        "section": item.get('section'),
                        "label": item.get('label'),
                    }
                    for item in remaining
                ],
            },
        )
    match['closed_at'] = _now_iso()
    match['closed_by'] = actor
    return _save_tournament_match(match)


async def _do_parse_result_photo(match: dict, file: UploadFile) -> dict:
    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="The uploaded photo is empty")
    if len(image_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Photo is too large (10 MB maximum)")
    content_type = file.content_type or "image/jpeg"
    if not content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Upload an image of the match summary")

    notes = []
    data_uri = (
        f"data:{content_type};base64,"
        + base64.b64encode(image_bytes).decode("ascii")
    )
    photo_url = None
    try:
        photo_url = upload_data_uri_to_cloudinary(data_uri, folder='match_results')
    except Exception as e:
        logger.warning(f"Result photo storage failed: {e}")
        photo_url = None
    if photo_url:
        match['result_photo_url'] = photo_url
    else:
        notes.append(
            "Photo could not be stored (Cloudinary unavailable) — "
            "the parse still ran; result_photo_url was left unchanged"
        )
    # Photo stored before parsing, so a parse failure still keeps it.
    _save_tournament_match(match)

    try:
        outcome = _parse_result_photo(image_bytes, content_type)
    except _ResultPhotoNotConfiguredError as e:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e)
        )
    except _ResultPhotoParseError as e:
        raise HTTPException(status_code=502, detail=str(e))

    match['result_photo_parsed'] = outcome['parsed']
    _save_tournament_match(match)
    return {
        "parsed": outcome['parsed'],
        "photo_url": match.get('result_photo_url'),
        "notes": notes + list(outcome.get('notes') or []),
    }


@api_router.post("/events/{event_id}/matches/generate")
async def generate_tournament_matches(event_id: str, payload: Optional[GenerateMatchesRequest] = None, current_user: dict = Depends(require_event_organizer)):
    """Generate one match per fixture from the saved schedule.

    404 if no schedule is saved; 409 if matches already exist and
    force is not true (force replaces matches and their prepared
    notification templates). Captain/official reminder templates are
    prepared (gated) for every match — nothing is sent.
    """
    await _require_tournament_owner(event_id, current_user)
    payload = payload or GenerateMatchesRequest()
    existing = _list_tournament_matches(event_id)
    if existing and not payload.force:
        raise HTTPException(
            status_code=409,
            detail="Matches already exist for this event — pass force=true to regenerate",
        )
    schedule_doc = _load_saved_schedule_doc(event_id)
    if not schedule_doc:
        raise HTTPException(
            status_code=404,
            detail="No saved schedule for this event — generate and save a schedule first",
        )
    try:
        matches = _tournament.generate_matches_from_schedule(
            event_id,
            schedule_doc,
            _load_event_teams(event_id),
            _load_checklist_template(event_id),
            venue=payload.venue,
            now=_now_iso(),
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    _replace_tournament_matches(event_id, matches)
    now = _now_iso()
    notifications = []
    for match in matches:
        notifications.extend(_tournament.match_generated_notifications(match, now))
    _save_tournament_notifications(event_id, notifications)
    return {"matches": matches, "count": len(matches)}


@api_router.get("/events/{event_id}/matches")
async def list_tournament_matches(event_id: str, current_user: dict = Depends(require_event_organizer)):
    """All matches for the event, sorted by match_number."""
    await _require_tournament_owner(event_id, current_user)
    return {"matches": _list_tournament_matches(event_id)}


@api_router.get("/events/{event_id}/matches/{match_id}")
async def get_tournament_match(event_id: str, match_id: str, current_user: dict = Depends(require_event_organizer)):
    await _require_tournament_owner(event_id, current_user)
    return _load_tournament_match_or_404(event_id, match_id)


@api_router.patch("/events/{event_id}/matches/{match_id}")
async def patch_tournament_match(event_id: str, match_id: str, payload: MatchPatchRequest, current_user: dict = Depends(require_event_organizer)):
    """Organiser edit before publishing (time/date/venue/teams);
    officials are editable anytime."""
    await _require_tournament_owner(event_id, current_user)
    match = _load_tournament_match_or_404(event_id, match_id)
    fields = payload.model_fields_set
    fixture_fields = fields & {"start_time", "end_time", "date", "venue", "team_a", "team_b"}
    if fixture_fields and (match.get('closed_at') or match.get('status') in ('completed', 'abandoned')):
        raise HTTPException(
            status_code=409,
            detail="This match is finished — only officials can still be edited",
        )
    if fields & {"team_a", "team_b", "date"} and match.get('status') not in ('scheduled', 'toss'):
        raise HTTPException(
            status_code=409,
            detail="Teams and date can only be edited before the match goes live",
        )
    for field in ("start_time", "end_time", "date", "venue", "team_a", "team_b"):
        if field in fields:
            match[field] = getattr(payload, field)
    if fields & {"team_a", "team_b"}:
        teams = _load_event_teams(event_id)
        match['team_a_id'] = _tournament.resolve_team_id(match.get('team_a'), teams)
        match['team_b_id'] = _tournament.resolve_team_id(match.get('team_b'), teams)
    if payload.officials is not None:
        # Merge over the full role set so records made before the
        # commentator/streaming/photographer roles existed gain those
        # keys (missing = unassigned) without losing existing names.
        officials = {
            **_tournament.empty_officials(),
            **(match.get('officials') or {}),
        }
        for field in payload.officials.model_fields_set:
            new_name = getattr(payload.officials, field)
            if (officials.get(field) or None) != (new_name or None):
                # The grant was issued to the previous name — it must
                # not keep working for whoever holds the old link.
                _revoke_active_grants(event_id, match_id, role=field)
            officials[field] = new_name
        match['officials'] = officials
    saved = _save_tournament_match(match)
    if payload.officials is not None:
        # Refresh the prepared (gated) official reminder so its
        # recipients carry the newly assigned names. Nothing sends.
        _save_tournament_notifications(
            event_id,
            [_tournament.official_reminder_notification(saved, _now_iso())],
        )
    return saved


@api_router.post("/events/{event_id}/matches/{match_id}/toss")
async def record_match_toss(event_id: str, match_id: str, payload: TossRequest, current_user: dict = Depends(require_event_organizer)):
    """Record the toss: status scheduled -> toss, checklist item
    toss_done auto-ticked with who/when, toss template prepared."""
    await _require_tournament_owner(event_id, current_user)
    match = _load_tournament_match_or_404(event_id, match_id)
    return _do_record_toss(
        event_id, match, payload.winner, payload.decision, payload.recorded_by
    )


@api_router.put("/events/{event_id}/matches/{match_id}/playing-xi")
async def set_match_playing_xi(event_id: str, match_id: str, payload: PlayingXIRequest, current_user: dict = Depends(require_event_organizer)):
    """Submit/lock one side's playing XI. When both sides are locked
    the playing_xis_locked checklist item auto-ticks."""
    await _require_tournament_owner(event_id, current_user)
    match = _load_tournament_match_or_404(event_id, match_id)
    return _do_set_playing_xi(
        match,
        payload.side,
        [player.model_dump() for player in payload.players],
        payload.locked,
        payload.locked_by or _tournament_actor(current_user),
    )


@api_router.get("/events/{event_id}/checklist-template")
async def get_checklist_template(event_id: str, current_user: dict = Depends(require_event_organizer)):
    """The event's checklist template (KGRA default if none saved)."""
    await _require_tournament_owner(event_id, current_user)
    return {"items": _load_checklist_template(event_id)}


@api_router.put("/events/{event_id}/checklist-template")
async def put_checklist_template(event_id: str, payload: ChecklistTemplateRequest, current_user: dict = Depends(require_event_organizer)):
    """Save the per-event checklist template. Matches already
    generated keep the checklist they were instantiated with."""
    await _require_tournament_owner(event_id, current_user)
    try:
        items = _tournament.normalise_checklist_template(
            [item.model_dump() for item in payload.items]
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"items": _save_checklist_template(event_id, items)}


@api_router.post("/events/{event_id}/matches/{match_id}/checklist/{item_key}/tick")
async def tick_match_checklist_item(event_id: str, match_id: str, item_key: str, payload: ChecklistTickRequest, current_user: dict = Depends(require_event_organizer)):
    await _require_tournament_owner(event_id, current_user)
    match = _load_tournament_match_or_404(event_id, match_id)
    return _do_tick_checklist(match, item_key, payload.ticked_by, note=payload.note)


@api_router.post("/events/{event_id}/matches/{match_id}/checklist/{item_key}/untick")
async def untick_match_checklist_item(event_id: str, match_id: str, item_key: str, current_user: dict = Depends(require_event_organizer)):
    await _require_tournament_owner(event_id, current_user)
    match = _load_tournament_match_or_404(event_id, match_id)
    return _do_untick_checklist(match, item_key)


@api_router.post("/events/{event_id}/matches/{match_id}/status")
async def set_match_status(event_id: str, match_id: str, payload: MatchStatusRequest, current_user: dict = Depends(require_event_organizer)):
    """Manual status move with transition validation (a completed
    match cannot go back; abandoned only from scheduled/toss/live)."""
    await _require_tournament_owner(event_id, current_user)
    match = _load_tournament_match_or_404(event_id, match_id)
    if payload.status not in _tournament.MATCH_STATUSES:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown match status '{payload.status}'",
        )
    try:
        _tournament.validate_status_transition(match.get('status'), payload.status)
    except ValueError as e:
        raise HTTPException(status_code=409, detail=str(e))
    match['status'] = payload.status
    return _save_tournament_match(match)


@api_router.post("/events/{event_id}/matches/{match_id}/result")
async def record_match_result(event_id: str, match_id: str, payload: MatchResultRequest, current_user: dict = Depends(require_event_organizer)):
    """Enter the result summary: winner, margin and points are
    computed, result_entered auto-ticks, status -> completed, and a
    result-broadcast template is prepared (gated, not sent)."""
    await _require_tournament_owner(event_id, current_user)
    match = _load_tournament_match_or_404(event_id, match_id)
    return _do_record_result(
        event_id, match, payload, _tournament_actor(current_user)
    )


@api_router.post("/events/{event_id}/matches/{match_id}/abandon")
async def abandon_match(event_id: str, match_id: str, payload: Optional[MatchAbandonRequest] = None, current_user: dict = Depends(require_event_organizer)):
    """Abandon the match: 1 point each, counts in the table."""
    await _require_tournament_owner(event_id, current_user)
    match = _load_tournament_match_or_404(event_id, match_id)
    if match.get('status') == 'abandoned':
        return match
    if match.get('closed_at') or match.get('status') == 'completed':
        raise HTTPException(status_code=409, detail="This match is already completed")
    payload = payload or MatchAbandonRequest()
    match['status'] = 'abandoned'
    match['result'] = _tournament.abandoned_result(payload.reason)
    _tournament.tick_checklist_item(
        match, 'result_entered', _tournament_actor(current_user), _now_iso()
    )
    saved = _save_tournament_match(match)
    _save_tournament_notifications(
        event_id, [_tournament.result_notification(saved, _now_iso())]
    )
    return saved


@api_router.post("/events/{event_id}/matches/{match_id}/close")
async def close_match(event_id: str, match_id: str, current_user: dict = Depends(require_event_organizer)):
    """Close the match — refused with 409 and the remaining items
    until every checklist item is ticked. That log is the audit
    trail if a result is disputed."""
    await _require_tournament_owner(event_id, current_user)
    match = _load_tournament_match_or_404(event_id, match_id)
    return _do_close_match(match, _tournament_actor(current_user))


@api_router.post("/events/{event_id}/matches/{match_id}/result/parse-photo")
async def parse_match_result_photo(event_id: str, match_id: str, file: UploadFile = File(...), current_user: dict = Depends(require_event_organizer)):
    """Parse a CricHeroes match-summary photo via Groq vision.

    The photo is stored on the match (result_photo_url) and the raw
    parse kept as an audit trail (result_photo_parsed); a result is
    NEVER saved here — the organiser confirms through the result
    endpoint. Partial extraction returns nulls + notes. Provider
    failure is 502 with the photo still stored where possible; no
    GROQ_API_KEY is a clear not-configured error (manual entry still
    works).
    """
    await _require_tournament_owner(event_id, current_user)
    match = _load_tournament_match_or_404(event_id, match_id)
    return await _do_parse_result_photo(match, file)


@api_router.get("/events/{event_id}/points-table")
async def get_points_table(event_id: str, current_user: dict = Depends(require_event_organizer)):
    await _require_tournament_owner(event_id, current_user)
    return _tournament.compute_points_table(_list_tournament_matches(event_id))


@api_router.get("/events/{event_id}/tournament")
async def get_public_tournament(event_id: str):
    """PUBLIC tournament page data — fixtures, points table, results
    and top performers. No auth: this is the page the league shares."""
    event = _load_event_dict(event_id)
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")
    matches = _list_tournament_matches(event_id)
    return {
        "event": {"id": event.get('id') or event_id, "name": event.get('name')},
        "matches": matches,
        "points_table": _tournament.compute_points_table(matches),
        "top_performers": _tournament.compute_top_performers(matches),
    }


@api_router.get("/events/{event_id}/notifications")
async def list_tournament_notifications(event_id: str, current_user: dict = Depends(require_event_organizer)):
    """Prepared notification templates. PREPARATION ONLY: every
    record is status "gated" and nothing sends them."""
    await _require_tournament_owner(event_id, current_user)
    notifications = _list_tournament_notifications(event_id)
    # event_id is storage bookkeeping on Firestore records; the
    # contract shape does not carry it.
    for notif in notifications:
        notif.pop('event_id', None)
    return {"notifications": notifications}


# --- Official access: organiser grant management ---
# Generate/regenerate/revoke a private link + PIN for one assigned
# official. The plaintext token and PIN are returned exactly once,
# in the creation response, for the organiser to copy and share
# himself (e.g. WhatsApp). Nothing is sent to anyone.

@api_router.get("/events/{event_id}/matches/{match_id}/official-access")
async def list_official_access(event_id: str, match_id: str, current_user: dict = Depends(require_event_organizer)):
    """Grants for this match — status only, never a secret."""
    await _require_tournament_owner(event_id, current_user)
    match = _load_tournament_match_or_404(event_id, match_id)
    now = datetime.now(timezone.utc)
    grants = [
        _official_access.public_view(grant, match, now)
        for grant in _list_official_grants(event_id, match_id)
    ]
    return {"grants": grants}


@api_router.post("/events/{event_id}/matches/{match_id}/official-access")
async def create_official_access(event_id: str, match_id: str, payload: OfficialAccessCreateRequest, current_user: dict = Depends(require_event_organizer)):
    """Generate (or regenerate) the link + PIN for one official role.

    Regenerating revokes the previous grant for that match + role,
    so the old link and PIN stop working immediately.
    """
    await _require_tournament_owner(event_id, current_user)
    match = _load_tournament_match_or_404(event_id, match_id)
    if not _official_access.is_valid_role(payload.role):
        raise HTTPException(status_code=400, detail=f"Unknown official role '{payload.role}'")
    official_name = ((match.get('officials') or {}).get(payload.role) or '').strip()
    if not official_name:
        raise HTTPException(
            status_code=400,
            detail=f"Assign a {_official_access.role_label(payload.role)} name first, then generate access",
        )
    _revoke_active_grants(event_id, match_id, role=payload.role)
    now = datetime.now(timezone.utc)
    grant, token, pin = _official_access.make_grant(
        event_id=event_id,
        match_id=match_id,
        role=payload.role,
        official_name=official_name,
        now=now,
    )
    _save_official_grant(grant)
    _refresh_official_reminder_with_link(match, grant, token)
    frontend = os.getenv('FRONTEND_URL', 'https://thepowerauction.com').rstrip('/')
    return {
        "grant": _official_access.public_view(grant, match, now),
        # Shown once, for the organiser to copy. Never stored,
        # never returned again.
        "token": token,
        "pin": pin,
        "path": f"/official/{token}",
        "url": f"{frontend}/official/{token}",
    }


@api_router.delete("/events/{event_id}/matches/{match_id}/official-access/{role}")
async def revoke_official_access(event_id: str, match_id: str, role: str, current_user: dict = Depends(require_event_organizer)):
    await _require_tournament_owner(event_id, current_user)
    _load_tournament_match_or_404(event_id, match_id)
    if not _official_access.is_valid_role(role):
        raise HTTPException(status_code=400, detail=f"Unknown official role '{role}'")
    revoked = _revoke_active_grants(event_id, match_id, role=role)
    return {"revoked": revoked}


# --- Official access: the official's scoped match-day view ---
# No account. Link token + PIN -> session, scoped server-side to the
# grant's one match. There is deliberately no official route to
# schedule editing, officials assignment, checklist-template editing,
# match generation, abandoning, or any other match/event — those
# endpoints require the organiser account and an official session
# token is not accepted there.

@api_router.get("/official-access/{token}")
async def official_access_info(token: str):
    """PIN screen context for a live link (name, role, fixture)."""
    grant, match = _require_official_grant(token)
    return {
        "official_name": grant.get('official_name'),
        "role": grant.get('role'),
        "role_label": _official_access.role_label(grant.get('role') or ''),
        "match": {
            "match_number": match.get('match_number'),
            "group": match.get('group'),
            "team_a": match.get('team_a'),
            "team_b": match.get('team_b'),
            "date": match.get('date'),
            "start_time": match.get('start_time'),
            "venue": match.get('venue'),
        },
    }


@api_router.post("/official-access/{token}/verify")
async def official_access_verify(token: str, payload: OfficialPinVerifyRequest):
    """PIN check with rate limiting: 5 wrong attempts lock PIN
    entry for 15 minutes. Correct PIN issues the session."""
    grant, match = _require_official_grant(token)
    now = datetime.now(timezone.utc)
    locked = _official_access.pin_locked_until(grant, now)
    if locked:
        minutes = max(1, int((locked - now).total_seconds() // 60) + 1)
        raise HTTPException(
            status_code=429,
            detail=f"Too many wrong PIN attempts — try again in about {minutes} minute(s), or ask the organiser to regenerate your access",
        )
    if not _official_access.verify_pin(grant, payload.pin):
        locked_now = _official_access.register_failed_pin(grant, now)
        _save_official_grant(grant)
        if locked_now:
            raise HTTPException(
                status_code=429,
                detail="Too many wrong PIN attempts — PIN entry is locked for 15 minutes",
            )
        raise HTTPException(status_code=401, detail="Wrong PIN — check and try again")
    session = _official_access.start_session(grant, match, now)
    _save_official_grant(grant)
    payload_out = _official_match_payload(grant, match)
    payload_out["session_token"] = session
    payload_out["session_expires_at"] = grant.get('session_expires_at')
    return payload_out


@api_router.get("/official-access/{token}/match")
async def official_get_match(token: str, request: Request):
    grant, match, _actor = _require_official_session(token, request)
    return _official_match_payload(grant, match)


@api_router.post("/official-access/{token}/toss")
async def official_record_toss(token: str, payload: TossRequest, request: Request):
    grant, match, actor = _require_official_session(token, request)
    saved = _do_record_toss(match['event_id'], match, payload.winner, payload.decision, actor)
    return _official_match_payload(grant, saved)


@api_router.put("/official-access/{token}/playing-xi")
async def official_set_playing_xi(token: str, payload: PlayingXIRequest, request: Request):
    grant, match, actor = _require_official_session(token, request)
    saved = _do_set_playing_xi(
        match,
        payload.side,
        [player.model_dump() for player in payload.players],
        payload.locked,
        actor,
    )
    return _official_match_payload(grant, saved)


@api_router.post("/official-access/{token}/checklist/{item_key}/tick")
async def official_tick_checklist(token: str, item_key: str, payload: ChecklistTickRequest, request: Request):
    grant, match, actor = _require_official_session(token, request)
    saved = _do_tick_checklist(match, item_key, actor, note=payload.note)
    return _official_match_payload(grant, saved)


@api_router.post("/official-access/{token}/checklist/{item_key}/untick")
async def official_untick_checklist(token: str, item_key: str, request: Request):
    grant, match, actor = _require_official_session(token, request)
    saved = _do_untick_checklist(match, item_key)
    return _official_match_payload(grant, saved)


@api_router.post("/official-access/{token}/result")
async def official_record_result(token: str, payload: MatchResultRequest, request: Request):
    grant, match, actor = _require_official_session(token, request)
    saved = _do_record_result(match['event_id'], match, payload, actor)
    return _official_match_payload(grant, saved)


@api_router.post("/official-access/{token}/result/parse-photo")
async def official_parse_result_photo(token: str, request: Request, file: UploadFile = File(...)):
    grant, match, _actor = _require_official_session(token, request)
    return await _do_parse_result_photo(match, file)


@api_router.post("/official-access/{token}/close")
async def official_close_match(token: str, request: Request):
    grant, match, actor = _require_official_session(token, request)
    saved = _do_close_match(match, actor)
    return _official_match_payload(grant, saved)


@api_router.get("/analytics/event/{event_id}", response_model=AuctionAnalytics)
async def get_event_analytics(event_id: str):
    """Get analytics for an event"""
    try:
        if _USE_POSTGRES and _pg:
            teams = _pg.list_teams(event_id)
            team_analytics = []
            for team_data in teams:
                players = _pg.list_players_for_team(team_data['id'])
                category_dist = {}
                for player_data in players:
                    cat_id = player_data['category_id']
                    category_dist[cat_id] = category_dist.get(cat_id, 0) + 1
                team_analytics.append(TeamAnalytics(
                    team_id=team_data['id'],
                    team_name=team_data['name'],
                    total_spent=team_data['spent'],
                    players_acquired=team_data['players_count'],
                    remaining_budget=team_data['remaining'],
                    category_distribution=category_dist
                ))
            all_players = _pg.list_players_for_event(event_id)
            total_players = len(all_players)
            sold_players = 0
            unsold_players = 0
            total_amount = 0
            highest_bid = 0
            for player_data in all_players:
                if player_data.get('status') == PlayerStatus.SOLD.value:
                    sold_players += 1
                    sold_price = player_data.get('sold_price') or 0
                    total_amount += sold_price
                    highest_bid = max(highest_bid, sold_price)
                elif player_data.get('status') == PlayerStatus.UNSOLD.value:
                    unsold_players += 1
            avg_price = total_amount / sold_players if sold_players > 0 else 0
            return AuctionAnalytics(
                event_id=event_id,
                total_players=total_players,
                sold_players=sold_players,
                unsold_players=unsold_players,
                total_amount_spent=total_amount,
                average_price=avg_price,
                highest_bid=highest_bid,
                teams=team_analytics
            )

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Get all teams for the event
        teams = db.collection('teams').where('event_id', '==', event_id).stream()
        team_analytics = []
        
        for team in teams:
            team_data = team.to_dict()
            
            # Get players for this team
            players = db.collection('players').where('sold_to_team_id', '==', team_data['id']).stream()
            category_dist = {}
            
            for player in players:
                player_data = player.to_dict()
                cat_id = player_data['category_id']
                category_dist[cat_id] = category_dist.get(cat_id, 0) + 1
            
            team_analytics.append(TeamAnalytics(
                team_id=team_data['id'],
                team_name=team_data['name'],
                total_spent=team_data['spent'],
                players_acquired=team_data['players_count'],
                remaining_budget=team_data['remaining'],
                category_distribution=category_dist
            ))
        
        # Get player statistics
        all_players = db.collection('players').stream()
        total_players = 0
        sold_players = 0
        unsold_players = 0
        total_amount = 0
        highest_bid = 0
        
        for player in all_players:
            total_players += 1
            player_data = player.to_dict()
            
            if player_data['status'] == PlayerStatus.SOLD.value:
                sold_players += 1
                sold_price = player_data.get('sold_price', 0)
                total_amount += sold_price
                highest_bid = max(highest_bid, sold_price)
            elif player_data['status'] == PlayerStatus.UNSOLD.value:
                unsold_players += 1
        
        avg_price = total_amount / sold_players if sold_players > 0 else 0
        
        return AuctionAnalytics(
            event_id=event_id,
            total_players=total_players,
            sold_players=sold_players,
            unsold_players=unsold_players,
            total_amount_spent=total_amount,
            highest_bid=highest_bid,
            average_price=avg_price,
            teams=team_analytics
        )
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

# ============= ROOT ROUTE =============

@api_router.get("/")
async def root():
    return {"message": "Sports Auction API", "version": "1.0.0"}

@api_router.get("/health")
async def health():
    backend = "postgres" if _USE_POSTGRES else "firestore"
    payload = {
        "status": "healthy",
        "data_backend": backend,
        "firebase": "connected" if db else "disconnected",
    }
    if _USE_POSTGRES and _pg:
        try:
            payload["postgres"] = "connected" if _pg.health_check() else "disconnected"
        except Exception as e:
            payload["postgres"] = f"error: {e}"
            payload["status"] = "degraded"
    return payload

# ============= BANK DETAILS ROUTES =============

@api_router.post("/settings/bank-details", response_model=BankDetails)
async def create_bank_details(bank_data: BankDetailsCreate, current_user: dict = Depends(require_event_organizer)):
    """Create or update bank details for the current user"""
    try:
        payload = {
            'bank_name': bank_data.bank_name,
            'account_holder_name': bank_data.account_holder_name,
            'account_number': bank_data.account_number,
            'ifsc_code': bank_data.ifsc_code,
            'swift_code': bank_data.swift_code,
            'branch_name': bank_data.branch_name,
            'upi_id': bank_data.upi_id,
        }

        if _USE_POSTGRES and _pg:
            return BankDetails(**_pg.upsert_bank_details(current_user['uid'], payload))

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Check if bank details already exist
        existing = db.collection('bank_details').where('user_id', '==', current_user['uid']).limit(1).stream()
        existing_doc = None
        for doc in existing:
            existing_doc = doc
            break
        
        current_time = datetime.now(timezone.utc).isoformat()
        
        if existing_doc:
            # Update existing bank details
            bank_id = existing_doc.id
            bank_doc = {
                **payload,
                'updated_at': current_time
            }
            db.collection('bank_details').document(bank_id).update(bank_doc)
            
            # Get the full document
            updated_doc = db.collection('bank_details').document(bank_id).get()
            return BankDetails(**updated_doc.to_dict())
        else:
            # Create new bank details
            bank_id = str(uuid.uuid4())
            bank_doc = {
                'id': bank_id,
                'user_id': current_user['uid'],
                **payload,
                'created_at': current_time,
                'updated_at': current_time
            }
            db.collection('bank_details').document(bank_id).set(bank_doc)
            return BankDetails(**bank_doc)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/settings/bank-details", response_model=Optional[BankDetails])
async def get_bank_details(current_user: dict = Depends(require_event_organizer)):
    """Get bank details for the current user"""
    try:
        if _USE_POSTGRES and _pg:
            data = _pg.get_bank_details(current_user['uid'])
            return BankDetails(**data) if data else None

        if not db:
            return None
        
        bank_docs = db.collection('bank_details').where('user_id', '==', current_user['uid']).limit(1).stream()
        
        for doc in bank_docs:
            bank_data = doc.to_dict()
            return BankDetails(**bank_data)
        
        return None
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

# ============= SUPER ADMIN PAYMENT GATEWAY SETTINGS =============

@api_router.post("/settings/payment-gateway", response_model=PaymentGatewaySettings)
async def create_payment_gateway_settings(settings_data: PaymentGatewaySettingsCreate, current_user: dict = Depends(require_super_admin)):
    """Create or update payment gateway settings - Super Admin only"""
    try:
        if _USE_POSTGRES and _pg:
            saved = _pg.upsert_payment_gateway_settings(
                {
                    'cashfree_app_id': settings_data.cashfree_app_id,
                    'cashfree_secret_key': settings_data.cashfree_secret_key,
                    'cashfree_mode': settings_data.cashfree_mode,
                },
                updated_by=current_user['uid'],
            )
            # Ensure required string timestamps for Pydantic model
            if not saved.get('created_at'):
                saved['created_at'] = datetime.now(timezone.utc).isoformat()
            if not saved.get('updated_at'):
                saved['updated_at'] = saved['created_at']
            if not saved.get('updated_by'):
                saved['updated_by'] = current_user['uid']
            return PaymentGatewaySettings(**saved)

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Check if settings already exist (only one record)
        existing = db.collection('payment_gateway_settings').limit(1).stream()
        existing_doc = None
        for doc in existing:
            existing_doc = doc
            break
        
        current_time = datetime.now(timezone.utc).isoformat()
        
        if existing_doc:
            # Update existing settings
            settings_id = existing_doc.id
            settings_doc = {
                'cashfree_app_id': settings_data.cashfree_app_id,
                'cashfree_secret_key': settings_data.cashfree_secret_key,
                'cashfree_mode': settings_data.cashfree_mode,
                'updated_at': current_time,
                'updated_by': current_user['uid']
            }
            db.collection('payment_gateway_settings').document(settings_id).update(settings_doc)
            
            # Get the full document
            updated_doc = db.collection('payment_gateway_settings').document(settings_id).get()
            return PaymentGatewaySettings(**updated_doc.to_dict())
        else:
            # Create new settings
            settings_id = 'payment_gateway_config'  # Fixed ID since there's only one
            settings_doc = {
                'id': settings_id,
                'cashfree_app_id': settings_data.cashfree_app_id,
                'cashfree_secret_key': settings_data.cashfree_secret_key,
                'cashfree_mode': settings_data.cashfree_mode,
                'created_at': current_time,
                'updated_at': current_time,
                'updated_by': current_user['uid']
            }
            db.collection('payment_gateway_settings').document(settings_id).set(settings_doc)
            return PaymentGatewaySettings(**settings_doc)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error saving payment gateway settings: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))

@api_router.get("/settings/payment-gateway", response_model=Optional[PaymentGatewaySettings])
async def get_payment_gateway_settings(current_user: dict = Depends(require_super_admin)):
    """Get payment gateway settings - Super Admin only"""
    try:
        if _USE_POSTGRES and _pg:
            data = _pg.get_payment_gateway_settings()
            if not data:
                return None
            # Env fallback may omit timestamps
            if not data.get('created_at'):
                data['created_at'] = datetime.now(timezone.utc).isoformat()
            if not data.get('updated_at'):
                data['updated_at'] = data['created_at']
            if not data.get('updated_by'):
                data['updated_by'] = data.get('updated_by') or 'unknown'
            return PaymentGatewaySettings(**data)

        if not db:
            return None
        
        settings_doc = db.collection('payment_gateway_settings').document('payment_gateway_config').get()
        
        if settings_doc.exists:
            return PaymentGatewaySettings(**settings_doc.to_dict())
        
        return None
    except Exception as e:
        logger.error(f"Error fetching payment gateway settings: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))


def _load_cashfree_settings() -> dict:
    """Load Cashfree credentials from active data backend."""
    if _USE_POSTGRES and _pg:
        settings_data = _pg.get_payment_gateway_settings()
        if not settings_data:
            raise HTTPException(
                status_code=400,
                detail="Payment gateway not configured. Contact PowerAuction admin.",
            )
        return settings_data

    if not db:
        raise HTTPException(status_code=503, detail="Database not available")
    settings_doc = db.collection('payment_gateway_settings').document('payment_gateway_config').get()
    if not settings_doc.exists:
        raise HTTPException(
            status_code=400,
            detail="Payment gateway not configured. Contact PowerAuction admin.",
        )
    return settings_doc.to_dict()


def _normalize_in_phone(raw_phone: str) -> str:
    phone = ''.join(filter(str.isdigit, (raw_phone or '').strip()))
    if len(phone) == 11 and phone.startswith('91'):
        phone = phone[2:]
    elif len(phone) > 10:
        phone = phone[-10:]
    if len(phone) != 10:
        raise HTTPException(
            status_code=400,
            detail="Invalid phone number. Please provide a 10-digit Indian mobile number",
        )
    return phone


# ============= PAYMENT ROUTES (CASHFREE) =============

# ---------------------------------------------------------------------------
# Cashfree payment completion — webhook-first registration recovery.
#
# The player may never come back from the payment gateway (UPI app-switch is
# the common case), so registration must NOT depend on the browser return.
# The form payload is saved on the payment order at create-order time, and
# the registration is completed server-side from that payload by any of:
#   * the Cashfree webhook (primary — server-to-server),
#   * /payments/verify (browser return fast path),
#   * /payments/reconcile (organizer-triggered safety net).
# All three funnel through _complete_paid_registration(), which is idempotent
# (guarded by the payment's registration_completed flag).
# ---------------------------------------------------------------------------

def _verify_cashfree_webhook_signature(timestamp: str, raw_body: bytes, signature: str, secret: str) -> bool:
    """Cashfree webhook signature: Base64(HMAC-SHA256(secret, timestamp + raw_body))."""
    if not timestamp or not signature or not secret:
        return False
    expected = base64.b64encode(
        hmac.new(secret.encode(), timestamp.encode() + raw_body, hashlib.sha256).digest()
    ).decode()
    return hmac.compare_digest(expected, signature)


def _load_payment(order_id: str):
    """Load a payment order from the active backend. Returns a dict or None."""
    if _USE_POSTGRES and _pg:
        return _pg.get_payment(order_id)
    if not db:
        return None
    doc = db.collection('payment_orders').document(order_id).get()
    return doc.to_dict() if doc.exists else None


def _get_payment_form_data(order_id: str, payment: dict):
    """Registration payload saved at order creation, or None (orders created
    before this fix have none — those stay organizer follow-ups)."""
    if _USE_POSTGRES and _pg:
        return _pg.get_payment_form_data(order_id)
    return payment.get('form_data')


def _update_payment_status(order_id: str, status_value: str, transaction_id=None, verified_at=None):
    if _USE_POSTGRES and _pg:
        fields = {'status': status_value}
        if transaction_id is not None:
            fields['transaction_id'] = transaction_id
        if verified_at is not None:
            fields['verified_at'] = verified_at
        _pg.update_payment(order_id, fields)
    else:
        fields = {'status': status_value}
        if transaction_id is not None:
            fields['transaction_id'] = transaction_id
        if verified_at is not None:
            fields['verified_at'] = verified_at.isoformat()
        db.collection('payment_orders').document(order_id).update(fields)


def _find_payment_for_customer(event_id: str, customer_phone: str):
    """Most recent payment order for a phone number in an event, if any.

    A completed PAID/SUCCESS order — or a VOUCHER redemption, which is
    created already-completed — wins over a newer abandoned PENDING order:
    the caller is the already-paid check, and a player who already paid
    (or registered free with a voucher) must get already-registered
    handling, not a second charge or a duplicate free registration.
    """
    phone = _normalize_in_phone(customer_phone)
    if _USE_POSTGRES and _pg:
        matches = [p for p in (_pg.list_payments(event_id) or [])
                   if (p.get('customer_phone') or '') == phone]
    elif db:
        docs = db.collection('payment_orders') \
            .where('event_id', '==', event_id) \
            .where('customer_phone', '==', phone).stream()
        matches = [d.to_dict() for d in docs]
    else:
        return None
    # created_at is an ISO string in both backends, so lexicographic order
    # is chronological order.
    matches.sort(key=lambda p: p.get('created_at') or '')
    completed = [p for p in matches
                 if p.get('status') in ('PAID', 'SUCCESS', 'VOUCHER')
                 and p.get('registration_completed')]
    if completed:
        return completed[-1]
    return matches[-1] if matches else None


def _create_registration_for_payment(event_id: str, order_id: str, form_data: dict):
    """Create the pending_approval registration from a stored form payload.
    Mirrors register_player_public's record shape. The registration-limit
    check is deliberately skipped here: payment is already captured, and
    registrations still need organizer approval, so the organizer remains
    the gate — silently dropping a paid registration would be worse.

    The payload is NOT re-validated against the registration form config
    here: it was already validated at intake (create-order), and blocking
    completion would strand paid orders if the organizer changed the
    config after payment. The voucher use, however, IS consumed here —
    at registration completion, not order creation — atomically with the
    registration insert, so a player who abandons checkout burns no use.
    If the voucher's cap was hit by an earlier completion, this raises
    and _complete_paid_registration reports creation_failed (organizer
    follow-up, same class as today's needs_followup edge: money taken,
    registration not created)."""
    player_data = PublicPlayerRegistration(**{**form_data, 'payment_order_id': order_id})
    payment = _load_payment(order_id)
    if _USE_POSTGRES and _pg:
        event_data = _pg.get_event(event_id)
        if not event_data:
            raise ValueError("Event not found")
        registration_id = str(uuid.uuid4())
        registration_doc = {
            'id': registration_id,
            'event_id': event_id,
            'status': 'pending_approval',
            'payment_order_id': order_id,
            **player_data.model_dump(exclude={'payment_order_id'})
        }
        if registration_doc.get('stats') and hasattr(registration_doc['stats'], 'model_dump'):
            registration_doc['stats'] = registration_doc['stats'].model_dump()
        # Copy the voucher / charged amounts from the payment order
        # (server truth) onto the registration.
        if payment:
            registration_doc['voucher_code'] = payment.get('voucher_code')
            registration_doc['amount_paid'] = payment.get('amount')
            registration_doc['discount_amount'] = payment.get('discount_amount')
            registration_doc['original_amount'] = payment.get('original_amount')
            # Category + member flag from the payment order (server truth),
            # overwriting the client-sent category id in the saved payload
            # with the stored category name.
            registration_doc['registration_category'] = payment.get('registration_category')
            registration_doc['is_member'] = payment.get('is_member')
        voucher_id = None
        if payment and payment.get('voucher_code'):
            voucher = _pg.get_voucher_by_code(event_id, payment['voucher_code'])
            if voucher:
                voucher_id = voucher['id']
            else:
                # Organizer deleted the code after the order was created
                # (deletion is only allowed while unused): the money was
                # already taken, so complete the registration anyway.
                logger.warning(
                    f"Voucher {payment['voucher_code']} for order {order_id} no longer "
                    f"exists at completion; completing without consuming a use")
        if voucher_id:
            # Also marks the payment registration_completed + registration_id.
            _pg.create_registration_with_voucher_consume(registration_doc, voucher_id)
        else:
            # Also marks the payment registration_completed + registration_id.
            _pg.create_registration(registration_doc)
        return registration_id
    if not db:
        raise ValueError("Database not available")
    event_doc = db.collection('events').document(event_id).get()
    if not event_doc.exists:
        raise ValueError("Event not found")
    registration_id = str(uuid.uuid4())
    registration_doc = {
        'id': registration_id,
        'event_id': event_id,
        'status': 'pending_approval',
        'registered_at': datetime.now(timezone.utc).isoformat(),
        'payment_order_id': order_id,
        **player_data.model_dump(exclude={'payment_order_id'})
    }
    if payment:
        registration_doc['voucher_code'] = payment.get('voucher_code')
        registration_doc['amount_paid'] = payment.get('amount')
        registration_doc['discount_amount'] = payment.get('discount_amount')
        registration_doc['original_amount'] = payment.get('original_amount')
        # Category + member flag from the payment order (server truth),
        # overwriting the client-sent category id in the saved payload
        # with the stored category name.
        registration_doc['registration_category'] = payment.get('registration_category')
        registration_doc['is_member'] = payment.get('is_member')
    if payment and payment.get('voucher_code'):
        voucher = _load_voucher_by_code(event_id, payment['voucher_code'])
        if voucher:
            voucher_ref = db.collection('vouchers').document(voucher['id'])
            registration_ref = db.collection('player_registrations').document(registration_id)
            payment_ref = db.collection('payment_orders').document(order_id)
            transaction = db.transaction()

            @firestore.transactional
            def _complete_with_voucher_consume(transaction):
                snap = _txn_snapshot(transaction, voucher_ref)
                if snap is not None and snap.exists:
                    valid, reason = validate_voucher(snap.to_dict(), event_id)
                    if not valid:
                        raise ValueError(reason)
                    transaction.update(voucher_ref, {'used_count': firestore.Increment(1)})
                # If the voucher was deleted after the order was created,
                # complete the registration anyway (money already taken).
                transaction.set(registration_ref, registration_doc)
                transaction.update(payment_ref, {
                    'registration_completed': True,
                    'registration_id': registration_id
                })

            try:
                _complete_with_voucher_consume(transaction)
            except ValueError as e:
                raise ValueError(_voucher_error_detail(str(e)))
            return registration_id
    db.collection('player_registrations').document(registration_id).set(registration_doc)
    db.collection('payment_orders').document(order_id).update({
        'registration_completed': True,
        'registration_id': registration_id
    })
    return registration_id


def _complete_paid_registration(order_id: str):
    """Idempotently complete the registration for a PAID order.
    Returns {'completed': bool, 'registration_id': str|None, 'reason': str|None}.

    Only PAID/SUCCESS orders complete here — VOUCHER rows (zero-amount
    full-voucher redemptions) are created already-completed alongside
    their registration, so they never pass through this function."""
    payment = _load_payment(order_id)
    if not payment:
        return {'completed': False, 'registration_id': None, 'reason': 'not_found'}
    if payment.get('status') not in ('PAID', 'SUCCESS'):
        return {'completed': False, 'registration_id': None, 'reason': 'not_paid'}
    if payment.get('registration_completed') and payment.get('registration_id'):
        return {'completed': True, 'registration_id': payment.get('registration_id'),
                'reason': 'already_completed'}
    form_data = _get_payment_form_data(order_id, payment)
    if not form_data:
        return {'completed': False, 'registration_id': None, 'reason': 'missing_form_data'}
    try:
        registration_id = _create_registration_for_payment(
            payment.get('event_id'), order_id, form_data)
    except Exception as e:
        logger.error(f"Failed to complete registration for order {order_id}: {e}")
        return {'completed': False, 'registration_id': None, 'reason': 'creation_failed'}
    return {'completed': True, 'registration_id': registration_id, 'reason': None}


def _fetch_cashfree_order(order_id: str):
    """Fetch an order from Cashfree. Returns (order_status, cf_order_id)."""
    settings_data = _load_cashfree_settings()
    cashfree_app_id = settings_data.get('cashfree_app_id')
    cashfree_secret_key = settings_data.get('cashfree_secret_key')
    cashfree_mode = settings_data.get('cashfree_mode', 'sandbox')
    if not cashfree_app_id or not cashfree_secret_key:
        raise HTTPException(status_code=400, detail="Payment gateway credentials not configured")
    cashfree_url = f"https://{'sandbox' if cashfree_mode == 'sandbox' else 'api'}.cashfree.com/pg/orders/{order_id}"
    headers = {
        "accept": "application/json",
        "x-api-version": "2023-08-01",
        "x-client-id": cashfree_app_id,
        "x-client-secret": cashfree_secret_key
    }
    response = requests.get(cashfree_url, headers=headers)
    if response.status_code != 200:
        logger.error(f"Cashfree verification error: {response.text}")
        raise HTTPException(status_code=400, detail="Failed to verify payment")
    data = response.json()
    return data.get('order_status'), data.get('cf_order_id')


@api_router.post("/payments/create-order", response_model=PaymentOrderResponse)
async def create_payment_order(order_data: PaymentOrderCreate):
    """Create a Cashfree payment order for player registration"""
    try:
        # Get event details from active backend
        if _USE_POSTGRES and _pg:
            event_data = _pg.get_event(order_data.event_id)
            if not event_data:
                raise HTTPException(status_code=404, detail="Event not found")
        else:
            if not db:
                raise HTTPException(status_code=503, detail="Database not available")
            event_doc = db.collection('events').document(order_data.event_id).get()
            if not event_doc.exists:
                raise HTTPException(status_code=404, detail="Event not found")
            event_data = event_doc.to_dict()

        payment_settings = event_data.get('payment_settings') or {}
        
        if not payment_settings.get('collect_payment'):
            raise HTTPException(status_code=400, detail="Payment not enabled for this event")
        
        registration_fee = payment_settings.get('registration_fee')
        if not registration_fee:
            raise HTTPException(status_code=400, detail="Registration fee not set")

        # Server-side enforcement of the event's registration form config
        # (required fields + conditions) on the payload saved with the
        # order — completion later trusts this saved payload, so it is
        # validated here, at intake.
        if order_data.form_data:
            form_errors = validate_registration_payload(event_data, order_data.form_data)
            if form_errors:
                raise HTTPException(status_code=400, detail=form_errors[0])
        
        settings_data = _load_cashfree_settings()
        cashfree_app_id = settings_data.get('cashfree_app_id')
        cashfree_secret_key = settings_data.get('cashfree_secret_key')
        cashfree_mode = settings_data.get('cashfree_mode', 'sandbox')
        
        if not cashfree_app_id or not cashfree_secret_key:
            raise HTTPException(status_code=400, detail="Payment gateway credentials not configured")

        # Never create a second charge for a player who already paid for
        # this event (e.g. paid in the UPI app, never returned, then retries).
        # A VOUCHER redemption counts like a paid one: re-submit means
        # already registered, not a second registration.
        existing = _find_payment_for_customer(order_data.event_id, order_data.customer_phone)
        if existing and existing.get('status') in ('PAID', 'SUCCESS', 'VOUCHER'):
            if existing.get('registration_completed'):
                raise HTTPException(status_code=400, detail="This number is already registered for this event.")
            if existing.get('status') == 'VOUCHER':
                # Defensive only: VOUCHER rows are created completed.
                raise HTTPException(
                    status_code=400,
                    detail="Payment already received for this event. Your registration is being confirmed — please contact the organizer if it is not visible.")
            result = _complete_paid_registration(existing['order_id'])
            if result['completed']:
                return PaymentOrderResponse(
                    order_id=existing['order_id'],
                    payment_session_id=existing.get('payment_session_id') or '',
                    order_amount=existing.get('amount') or int(registration_fee),
                    order_currency='INR',
                    already_paid=True,
                    registration_id=result['registration_id'],
                )
            raise HTTPException(
                status_code=400,
                detail="Payment already received for this event. Your registration is being confirmed — please contact the organizer if it is not visible.")

        # Category pricing (issue #57): the fee for THIS registration is
        # the category price for the picked category + phone — not the
        # base fee. The voucher (if any) is applied on top of it.
        category_id = (order_data.form_data or {}).get('registration_category')
        category_fee, is_member, category = _resolve_category_fee(
            event_data, category_id, order_data.customer_phone,
            require_category=True)

        # Partial voucher: re-validate the code and compute the amount due
        # server-side from the category price + the stored voucher — never
        # the client-sent amount. The use is NOT consumed here; it is consumed
        # at registration completion (_create_registration_for_payment),
        # so a player who abandons checkout burns no use. A code that
        # covers the whole fee (amount_due == 0) has no Cashfree order to
        # create — it registers directly via register-player instead.
        voucher_code = None
        amount_due = int(category_fee)
        discount = 0
        if order_data.voucher_code:
            _voucher, amount_due, discount = _validate_voucher_for_redemption(
                order_data.event_id, order_data.voucher_code, int(category_fee))
            voucher_code = normalize_code(order_data.voucher_code)
            if amount_due == 0:
                raise HTTPException(
                    status_code=400,
                    detail="This voucher covers the full fee — register directly with the voucher code instead of paying.")

        # Create unique order ID
        order_id = f"order_{order_data.event_id[:8]}_{str(uuid.uuid4())[:8]}"
        
        # Cashfree API endpoint based on mode
        cashfree_url = f"https://{'sandbox' if cashfree_mode == 'sandbox' else 'api'}.cashfree.com/pg/orders"
        
        phone = _normalize_in_phone(order_data.customer_phone)
        
        # Prepare order data for Cashfree — order_amount is the server-computed
        # amount_due (fee minus voucher discount), never the client-sent amount.
        cashfree_order_data = {
            "order_id": order_id,
            "order_amount": amount_due,
            "order_currency": "INR",
            "customer_details": {
                "customer_id": order_id,
                "customer_name": order_data.customer_name,
                "customer_email": order_data.customer_email,
                "customer_phone": phone
            },
            "order_meta": {
                "return_url": f"{os.getenv('FRONTEND_URL', 'http://localhost:3000')}/auctions/{order_data.event_id}/register?payment=success&order_id={order_id}",
                "notify_url": f"{os.getenv('BACKEND_URL', 'http://localhost:8000')}/api/payments/webhook"
            }
        }
        
        # Make API call to Cashfree
        headers = {
            "accept": "application/json",
            "x-api-version": "2023-08-01",
            "content-type": "application/json",
            "x-client-id": cashfree_app_id,
            "x-client-secret": cashfree_secret_key
        }
        
        response = requests.post(cashfree_url, json=cashfree_order_data, headers=headers)
        
        if response.status_code != 200:
            logger.error(f"Cashfree API error: {response.text}")
            raise HTTPException(status_code=400, detail=f"Failed to create payment order: {response.text}")
        
        cashfree_response = response.json()
        
        # Store payment order in active backend. amount is what is actually
        # charged; original_amount is the category price before the voucher
        # and discount_amount the rupees saved by the voucher (both None
        # without a voucher). registration_category / is_member are the
        # server truth copied onto the registration at completion.
        payment_doc = {
            'order_id': order_id,
            'event_id': order_data.event_id,
            'customer_name': order_data.customer_name,
            'customer_email': order_data.customer_email,
            'customer_phone': phone,
            'amount': int(amount_due),
            'currency': 'INR',
            'status': 'PENDING',
            'payment_session_id': cashfree_response.get('payment_session_id'),
            'voucher_code': voucher_code,
            'original_amount': int(category_fee),
            'discount_amount': discount,
            'registration_category': category['name'] if category else None,
            'is_member': is_member,
            'created_at': datetime.now(timezone.utc).isoformat()
        }
        if _USE_POSTGRES and _pg:
            _pg.create_payment(payment_doc)
        else:
            db.collection('payment_orders').document(order_id).set(payment_doc)

        # Save the registration payload on the order so the webhook, verify
        # and reconcile paths can complete the registration server-side
        # even if the player never returns from the gateway.
        if order_data.form_data:
            if _USE_POSTGRES and _pg:
                _pg.set_payment_form_data(order_id, order_data.form_data)
            else:
                db.collection('payment_orders').document(order_id).update(
                    {'form_data': order_data.form_data})

        return PaymentOrderResponse(
            order_id=order_id,
            payment_session_id=cashfree_response.get('payment_session_id'),
            order_amount=amount_due,
            order_currency='INR'
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating payment order: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/payments/verify", response_model=PaymentVerificationResponse)
async def verify_payment(verification_data: PaymentVerificationRequest):
    """Verify payment status with Cashfree"""
    try:
        if _USE_POSTGRES and _pg:
            payment_data = _pg.get_payment(verification_data.order_id)
            if not payment_data:
                raise HTTPException(status_code=404, detail="Payment order not found")
        else:
            if not db:
                raise HTTPException(status_code=503, detail="Database not available")
            payment_doc = db.collection('payment_orders').document(verification_data.order_id).get()
            if not payment_doc.exists:
                raise HTTPException(status_code=404, detail="Payment order not found")
            payment_data = payment_doc.to_dict()
        
        # Verify with Cashfree API
        order_status, transaction_id = _fetch_cashfree_order(verification_data.order_id)
        verified_at = datetime.now(timezone.utc)

        _update_payment_status(verification_data.order_id, order_status,
                               transaction_id=transaction_id, verified_at=verified_at)

        # Browser return fast path: complete the registration server-side
        # from the payload saved at order creation (same operation the
        # webhook performs — idempotent, so both can fire safely).
        completion = {'completed': False, 'registration_id': None}
        if order_status in ('PAID', 'SUCCESS'):
            completion = _complete_paid_registration(verification_data.order_id)

        # Return the saved registration payload so the success screen can
        # render the registration ticket after a gateway return (a fresh
        # page load holds no form state). Already stored on the payment
        # order — nothing new is read or written here.
        form_data = _get_payment_form_data(verification_data.order_id, payment_data)

        return PaymentVerificationResponse(
            payment_status=order_status,
            order_id=verification_data.order_id,
            order_amount=payment_data.get('amount'),
            transaction_id=transaction_id,
            registration_completed=completion['completed'],
            registration_id=completion['registration_id'],
            form_data=form_data,
            voucher_code=payment_data.get('voucher_code'),
            registration_category=payment_data.get('registration_category'),
            is_member=payment_data.get('is_member'),
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error verifying payment: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/payments/webhook")
async def cashfree_webhook(request: Request):
    """Cashfree server-to-server webhook (the notify_url set at order creation).
    Signature-verified; completes the registration even when the player never
    returns from the gateway. Always answers 200 for well-formed, verified
    calls so Cashfree does not retry endlessly; 400 only on bad signature
    or malformed payload."""
    raw_body = await request.body()
    signature = request.headers.get('x-webhook-signature')
    timestamp = request.headers.get('x-webhook-timestamp')
    try:
        settings_data = _load_cashfree_settings()
    except HTTPException:
        logger.error("Cashfree webhook: gateway settings missing, cannot verify signature")
        raise HTTPException(status_code=400, detail="Payment gateway not configured")
    if not _verify_cashfree_webhook_signature(
            timestamp, raw_body, signature, settings_data.get('cashfree_secret_key')):
        logger.warning("Cashfree webhook: invalid signature")
        raise HTTPException(status_code=400, detail="Invalid webhook signature")
    try:
        payload = json.loads(raw_body.decode('utf-8'))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid webhook payload")
    data = payload.get('data') or {}
    order_data = data.get('order') or {}
    order_id = order_data.get('order_id') or data.get('order_id')
    order_status = order_data.get('order_status') or data.get('order_status')
    if not order_id or not order_status:
        logger.warning(f"Cashfree webhook: missing order id/status (type={payload.get('type')})")
        return {"status": "OK"}
    if not _load_payment(order_id):
        logger.warning(f"Cashfree webhook: unknown order {order_id}")
        return {"status": "OK"}
    if order_status in ('PAID', 'SUCCESS'):
        payment_info = data.get('payment') or {}
        _update_payment_status(
            order_id, order_status,
            transaction_id=payment_info.get('cf_payment_id'),
            verified_at=datetime.now(timezone.utc))
        result = _complete_paid_registration(order_id)
        logger.info(f"Cashfree webhook: order {order_id} {order_status}, "
                    f"registration completed={result['completed']} reason={result['reason']}")
    else:
        _update_payment_status(order_id, order_status)
        logger.info(f"Cashfree webhook: order {order_id} status updated to {order_status}")
    return {"status": "OK"}


@api_router.post("/auctions/{event_id}/payments/reconcile")
async def reconcile_event_payments(event_id: str, current_user: dict = Depends(get_current_user)):
    """Organizer safety net: re-check PENDING orders against Cashfree and
    complete registrations for any that are actually PAID. Orders younger
    than 10 minutes are skipped so in-flight checkouts are not disturbed."""
    try:
        if _USE_POSTGRES and _pg:
            event_data = _pg.get_event(event_id)
            if not event_data:
                raise HTTPException(status_code=404, detail="Event not found")
            user = _pg.get_user(current_user['uid'])
            role = (user or {}).get('role') or current_user.get('role')
            if role != 'super_admin' and event_data.get('created_by') != current_user.get('uid'):
                raise HTTPException(status_code=403, detail="Not authorized to reconcile payments for this event")
            payments_raw = _pg.list_payments(event_id)
        else:
            if not db:
                raise HTTPException(status_code=503, detail="Database not available")
            event_doc = db.collection('events').document(event_id).get()
            if not event_doc.exists:
                raise HTTPException(status_code=404, detail="Event not found")
            event_data = event_doc.to_dict()
            if current_user.get('role') != 'super_admin' and event_data.get('created_by') != current_user.get('uid'):
                raise HTTPException(status_code=403, detail="Not authorized to reconcile payments for this event")
            payments_raw = [d.to_dict() for d in
                            db.collection('payment_orders').where('event_id', '==', event_id).stream()]

        grace_cutoff = datetime.now(timezone.utc).timestamp() - 10 * 60
        summary = {'event_id': event_id, 'checked': 0, 'confirmed': [],
                   'still_pending': 0, 'failed': [], 'needs_followup': [], 'errors': []}
        for payment in payments_raw:
            # Only PENDING orders are re-checked against Cashfree. VOUCHER
            # rows (zero-amount full-voucher redemptions) are never PENDING
            # and have no Cashfree order — they must never reach the lookup
            # below.
            if payment.get('status') != 'PENDING':
                continue
            created_at = payment.get('created_at')
            try:
                created_ts = datetime.fromisoformat(
                    str(created_at).replace('Z', '+00:00')).timestamp()
            except Exception:
                created_ts = 0  # unparseable: check it rather than skip it
            if created_ts > grace_cutoff:
                continue
            order_id = payment.get('order_id')
            summary['checked'] += 1
            try:
                order_status, transaction_id = _fetch_cashfree_order(order_id)
            except Exception as e:
                logger.error(f"Reconcile: Cashfree lookup failed for {order_id}: {e}")
                summary['errors'].append(order_id)
                continue
            if order_status in ('PAID', 'SUCCESS'):
                _update_payment_status(order_id, order_status,
                                       transaction_id=transaction_id,
                                       verified_at=datetime.now(timezone.utc))
                result = _complete_paid_registration(order_id)
                if result['completed']:
                    summary['confirmed'].append(order_id)
                else:
                    # Paid at Cashfree but no saved payload (pre-fix order) or
                    # a creation failure: organizer follow-up, never a re-charge.
                    summary['needs_followup'].append(order_id)
            elif order_status in ('FAILED', 'CANCELLED', 'EXPIRED'):
                _update_payment_status(order_id, order_status)
                summary['failed'].append(order_id)
            else:
                summary['still_pending'] += 1
        return summary
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error reconciling payments: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))


@api_router.get("/auctions/{event_id}/payments")
async def get_event_payments(event_id: str, current_user: dict = Depends(get_current_user)):
    """Get all payments for a specific event"""
    try:
        if _USE_POSTGRES and _pg:
            event_data = _pg.get_event(event_id)
            if not event_data:
                raise HTTPException(status_code=404, detail="Event not found")
            user = _pg.get_user(current_user['uid'])
            role = (user or {}).get('role') or current_user.get('role')
            if role != 'super_admin' and event_data.get('created_by') != current_user.get('uid'):
                raise HTTPException(status_code=403, detail="Not authorized to view payments for this event")
            payments_raw = _pg.list_payments(event_id)
            payments = []
            total_amount = 0
            successful_payments = 0
            pending_payments = 0
            failed_payments = 0
            voucher_payments = 0
            for payment_data in payments_raw:
                payment_data = dict(payment_data)
                payment_data['id'] = payment_data.get('order_id')
                payments.append(payment_data)
                status = payment_data.get('status', 'PENDING')
                amount = payment_data.get('amount') or 0
                if status in ['PAID', 'SUCCESS', 'VOUCHER']:
                    # VOUCHER rows are successful registrations at ₹0: they
                    # count as successful (adding ₹0 to revenue), not failed.
                    successful_payments += 1
                    total_amount += amount
                    if status == 'VOUCHER':
                        voucher_payments += 1
                elif status == 'PENDING':
                    pending_payments += 1
                else:
                    failed_payments += 1
            payments.sort(key=lambda x: x.get('created_at') or '', reverse=True)
            return {
                'event_id': event_id,
                'event_name': event_data.get('name'),
                'payments': payments,
                'statistics': {
                    'total_amount': total_amount,
                    'total_payments': len(payments),
                    'successful_payments': successful_payments,
                    'pending_payments': pending_payments,
                    'failed_payments': failed_payments,
                    'voucher_payments': voucher_payments,
                    'registration_fee': (event_data.get('payment_settings') or {}).get('registration_fee', 0)
                }
            }

        if not db:
            raise HTTPException(status_code=503, detail="Database not available")
        
        # Check if user has access to this event
        event_doc = db.collection('events').document(event_id).get()
        if not event_doc.exists:
            raise HTTPException(status_code=404, detail="Event not found")
        
        event_data = event_doc.to_dict()
        
        # Super admin can see all, organizers can see only their events
        if current_user.get('role') != 'super_admin' and event_data.get('created_by') != current_user.get('uid'):
            raise HTTPException(status_code=403, detail="Not authorized to view payments for this event")
        
        # Get all payments for this event
        payments_query = db.collection('payment_orders').where('event_id', '==', event_id).stream()
        
        payments = []
        total_amount = 0
        successful_payments = 0
        pending_payments = 0
        failed_payments = 0
        voucher_payments = 0
        
        for payment_doc in payments_query:
            payment_data = payment_doc.to_dict()
            payment_data['id'] = payment_doc.id
            payments.append(payment_data)
            
            # Calculate statistics
            status = payment_data.get('status', 'PENDING')
            amount = payment_data.get('amount', 0)
            
            if status in ['PAID', 'SUCCESS', 'VOUCHER']:
                # VOUCHER rows are successful registrations at ₹0: they
                # count as successful (adding ₹0 to revenue), not failed.
                successful_payments += 1
                total_amount += amount
                if status == 'VOUCHER':
                    voucher_payments += 1
            elif status == 'PENDING':
                pending_payments += 1
            else:
                failed_payments += 1
        
        # Sort by created_at descending (newest first)
        payments.sort(key=lambda x: x.get('created_at', ''), reverse=True)
        
        return {
            'event_id': event_id,
            'event_name': event_data.get('name'),
            'payments': payments,
            'statistics': {
                'total_amount': total_amount,
                'total_payments': len(payments),
                'successful_payments': successful_payments,
                'pending_payments': pending_payments,
                'failed_payments': failed_payments,
                'voucher_payments': voucher_payments,
                'registration_fee': event_data.get('payment_settings', {}).get('registration_fee', 0)
            }
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching event payments: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))

# Include router in main app
app.include_router(api_router)

# Add root-level health check for Railway deployment
@app.get("/health")
async def root_health():
    return {
        "status": "healthy",
        "firebase": "connected" if db else "disconnected"
    }

@app.get("/")
async def root():
    return {"message": "Sports Auction API", "status": "running", "version": "1.0.0"}

# Add CORS middleware - Temporary fix for deployment
# Allow all origins to troubleshoot CORS issues
logger.info("Setting up CORS middleware with permissive settings")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Allow all origins temporarily
    allow_credentials=False,  # Set to False when using wildcard origins
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "HEAD", "PATCH"],
    allow_headers=["*"],
)
