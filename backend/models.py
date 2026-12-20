from pydantic import BaseModel, Field, ConfigDict, BeforeValidator, field_validator
from typing import List, Optional, Dict, Any, Union, Annotated
from datetime import datetime, date
from enum import Enum

class UserRole(str, Enum):
    SUPER_ADMIN = "super_admin"
    EVENT_ORGANIZER = "event_organizer" 
    TEAM_ADMIN = "team_admin"
    AUCTIONEER = "auctioneer"
    VIEWER = "viewer"

class AuctionStatus(str, Enum):
    NOT_STARTED = "not_started"
    IN_PROGRESS = "in_progress"
    PAUSED = "paused"
    COMPLETED = "completed"

class PlayerStatus(str, Enum):
    AVAILABLE = "available"
    SOLD = "sold"
    UNSOLD = "unsold"
    CURRENT = "current"
    # Skipped from the block without sale / unsold — can re-enter later
    ON_HOLD = "on_hold"

# User Models
class UserCreate(BaseModel):
    email: str
    password: str
    role: UserRole = UserRole.EVENT_ORGANIZER
    display_name: str
    mobile_number: Optional[str] = None
    team_id: Optional[str] = None

class UserResponse(BaseModel):
    uid: str
    email: str
    role: UserRole
    display_name: str
    mobile_number: Optional[str] = None
    team_id: Optional[str] = None

class LoginRequest(BaseModel):
    email: str
    password: str

class TokenResponse(BaseModel):
    token: str
    user: UserResponse

# Event Models
class BidIncrementTier(BaseModel):
    """One step of an event's operator-bidding increment ladder (issue #94).

    The tier applies while the current bid is strictly below ``up_to``.
    The last tier must be open-ended (``up_to`` null) so there is always
    an increment. Default ladder (base 10k): +5k until 50k, +10k until
    100k, +20k after.
    """
    up_to: Optional[int] = None
    increment: int


class EventRules(BaseModel):
    min_squad_size: int = 11
    max_squad_size: int = 18
    min_bid_increment: int = 50000
    max_foreign_players: Optional[int] = None
    timer_duration: int = 60  # seconds per player
    rtm_cards_per_team: int = 2
    # Operator-bidding increment ladder (issue #94). None = default ladder
    # (+5k < 50k, +10k < 100k, +20k above). Stored in Event.rules JSONB /
    # the Firestore event doc, so no migration is needed.
    bid_increment_tiers: Optional[List[BidIncrementTier]] = None

class PaymentSettings(BaseModel):
    collect_payment: bool = False
    registration_fee: Optional[int] = None  # Amount to collect

class RegistrationFormFieldCondition(BaseModel):
    """One validation rule on a registration form field.

    kind:
      - "value": compare the field's numeric value (number fields, e.g. Age)
      - "date": compare the field's date value (date fields, e.g. Date of birth)
      - "age": compute age in years from the field's date value and compare
    op: lt | lte | gt | gte | eq
    value: number for "value"/"age" rules, "YYYY-MM-DD" string for "date" rules
    """

    kind: str = "value"
    op: str
    value: Union[float, str]
    message: Optional[str] = None  # custom error shown to the player


class RegistrationFormField(BaseModel):
    id: str
    key: str
    label: str
    type: str = "text"  # text, textarea, number, email, tel, date, select, image, file
    enabled: bool = False
    required: bool = False
    builtin: bool = False
    locked: bool = False
    placeholder: Optional[str] = None
    options: Optional[List[str]] = None  # for select / dropdown
    conditions: Optional[List[RegistrationFormFieldCondition]] = None


class RegistrationCategory(BaseModel):
    """One organizer-created registration category (issue #57).

    pricing_type: "flat" (one price), "member_tiered" (member price vs
    non-member price, decided by the player's mobile number) or
    "voucher" (base fee, voucher discount on top).
    """

    id: str
    name: str
    pricing_type: str = "flat"
    member_price: Optional[int] = None
    non_member_price: Optional[int] = None
    flat_price: Optional[int] = None


class RegistrationFormConfig(BaseModel):
    fields: List[RegistrationFormField] = []
    # Optional WhatsApp group invite link, set by the organizer in the
    # Registration form settings. Shown to confirmed players only, as a
    # "Join WhatsApp group" button on their registration ticket.
    whatsapp_group_link: Optional[str] = None
    # Organizer-created registration categories with per-category pricing
    # rules (issue #57). Empty = today's single base fee for everyone.
    categories: List[RegistrationCategory] = []

    @field_validator("whatsapp_group_link")
    @classmethod
    def _validate_whatsapp_group_link(cls, v):
        # Imported here (not at module top): app.registration_form is
        # stdlib-only, but keeping the import local avoids any import-order
        # coupling between the models module and the app package.
        from app.registration_form import (
            normalize_whatsapp_group_link,
            validate_whatsapp_group_link,
        )

        error = validate_whatsapp_group_link(v)
        if error is not None:
            raise ValueError(error)
        return normalize_whatsapp_group_link(v)

    @field_validator("categories", mode="before")
    @classmethod
    def _validate_categories(cls, v):
        # mode="before": normalise (including generating an id when one
        # is missing) before pydantic coerces each item into
        # RegistrationCategory.
        from app.registration_form import (
            normalize_registration_categories,
            validate_registration_categories,
        )

        error = validate_registration_categories(v)
        if error is not None:
            raise ValueError(error)
        return normalize_registration_categories(v)


class EventCreate(BaseModel):
    name: str
    date: str
    rules: EventRules
    description: Optional[str] = None
    logo_url: Optional[str] = None
    organizer_logo_url: Optional[str] = None
    banner_url: Optional[str] = None
    payment_settings: Optional[PaymentSettings] = PaymentSettings()
    has_registration_limit: bool = False
    registration_limit: Optional[int] = None
    registration_form_config: Optional[RegistrationFormConfig] = None
    # Stored player serial numbers (issue #91): first number assigned in
    # this event. 1 by default; the organiser may start higher. None
    # means "leave unchanged" on update (so a settings save that omits
    # the field cannot clobber a configured start back to 1).
    serial_starting_number: Optional[int] = None
    # Player-card template config (issue #92): which template fields
    # are visible on the LED-wall card and the PDF export. None means
    # "leave unchanged" on update; the frontend sends the full config
    # (see frontend/src/lib/playerCardConfig.js) when the organiser
    # saves the card settings. Unknown keys are ignored client-side.
    player_card_config: Optional[Dict[str, Any]] = None

    @field_validator("serial_starting_number")
    @classmethod
    def _serial_start_at_least_one(cls, v: Optional[int]) -> Optional[int]:
        if v is not None and v < 1:
            raise ValueError("serial_starting_number must be at least 1")
        return v

class Event(BaseModel):
    id: str
    name: str
    date: str
    status: AuctionStatus = AuctionStatus.NOT_STARTED
    rules: EventRules
    description: Optional[str] = None
    logo_url: Optional[str] = None
    organizer_logo_url: Optional[str] = None
    banner_url: Optional[str] = None
    # Display-board template (issue #95): one of midnight / emerald / royal.
    # Defaults to midnight (the look the boards shipped with) for events
    # created before this field existed. Set via
    # PUT /auctions/{event_id}/board-theme only — the full-event PUT
    # deliberately leaves it out so an event edit can never reset it.
    board_theme: str = "midnight"
    created_at: str
    created_by: str
    organizer_name: Optional[str] = None
    organizer_mobile: Optional[str] = None
    payment_settings: Optional[PaymentSettings] = PaymentSettings()
    has_registration_limit: bool = False
    registration_limit: Optional[int] = None
    registration_form_config: Optional[Dict[str, Any]] = None
    # Stored player serial numbers (issue #91): first number assigned in
    # this event (default 1). Old docs without the field read as 1.
    serial_starting_number: int = 1
    # Player-card template config (issue #92): field-visibility toggles
    # for the player card (LED wall + PDF export). None = never
    # configured; the frontend treats that as "show everything".
    player_card_config: Optional[Dict[str, Any]] = None


class BoardThemeUpdate(BaseModel):
    """Display-board template choice (issue #95)."""

    board_theme: str


class DisplayModeUpdate(BaseModel):
    """Display-board mode choice: ``player`` card or ``teams`` scoreboard."""

    mode: str

# Category Models
class CategoryCreate(BaseModel):
    name: str
    description: Optional[str] = None
    event_id: str
    min_players: int
    max_players: int
    color: str
    base_price: int  # Base price for this category

class Category(BaseModel):
    id: str
    name: str
    description: Optional[str] = None
    event_id: str
    min_players: int
    max_players: int
    color: str
    base_price: int  # Base price for this category

# Bank Details Models
class BankDetailsCreate(BaseModel):
    bank_name: str
    account_holder_name: str
    account_number: str
    ifsc_code: Optional[str] = None
    swift_code: Optional[str] = None
    branch_name: Optional[str] = None
    upi_id: Optional[str] = None

class BankDetails(BaseModel):
    id: str
    user_id: str
    bank_name: str
    account_holder_name: str
    account_number: str
    ifsc_code: Optional[str] = None
    swift_code: Optional[str] = None
    branch_name: Optional[str] = None
    upi_id: Optional[str] = None
    created_at: str
    updated_at: str

# Super Admin Payment Gateway Settings
class PaymentGatewaySettingsCreate(BaseModel):
    cashfree_app_id: str
    cashfree_secret_key: str
    cashfree_mode: str = "sandbox"  # sandbox or production

class PaymentGatewaySettings(BaseModel):
    id: str
    cashfree_app_id: str
    cashfree_secret_key: str
    cashfree_mode: str
    created_at: str
    updated_at: str
    updated_by: str  # Super admin who updated

# Payment Models
class PaymentOrderCreate(BaseModel):
    event_id: str
    customer_name: str
    customer_email: str
    customer_phone: str
    amount: float
    # Full register-player payload, saved on the order so the server can
    # complete the registration even if the player never returns from the
    # payment gateway (see _complete_paid_registration in server.py).
    form_data: Optional[Dict[str, Any]] = None
    # Optional voucher code. The discount is always computed server-side
    # from the stored voucher + the event fee; the client-sent amount is
    # ignored (as it already was for the fee itself).
    voucher_code: Optional[str] = None


# Voucher Models
def _expires_at_end_of_day(value):
    """Normalize a voucher expiry before pydantic parses it.

    The frontend sends expires_at as a date-only string (YYYY-MM-DD, from
    a date input). A bare date means the END of that day: a voucher
    expiring 2026-12-01 is usable throughout 1 Dec, not just until
    midnight at its start. The end of day is 23:59:59.999999 UTC — the
    server compares expiries in UTC (see app/vouchers._parse_expires_at,
    which applies the same rule to stored date-only strings). Full ISO
    datetimes pass through unchanged; unparseable values are left for
    pydantic to reject with a 422.
    """
    if isinstance(value, str):
        text = value.strip()
        if len(text) == 10:
            try:
                day = date.fromisoformat(text)
            except ValueError:
                return value
            return datetime(day.year, day.month, day.day, 23, 59, 59, 999999)
    return value


# A voucher expiry: full ISO datetime, or a bare YYYY-MM-DD date (end of day).
ExpiresAt = Annotated[datetime, BeforeValidator(_expires_at_end_of_day)]


class VoucherCreate(BaseModel):
    """Organizer creates one voucher code for one event.

    type: "full" (free entry, value must be empty) | "percent" (value 1-99)
    | "fixed" (value >= 1 rupee off). code: optional organizer-chosen code
    (4-20 chars A-Z 0-9 + "-"); when omitted the server generates an
    8-char Crockford base32 code. max_uses: null = unlimited.
    expires_at: full ISO datetime, or a bare YYYY-MM-DD date (see
    _expires_at_end_of_day — a date means the end of that day, UTC).
    """

    type: str
    value: Optional[int] = None
    max_uses: Optional[int] = None
    expires_at: Optional[ExpiresAt] = None
    code: Optional[str] = None
    label: Optional[str] = None


class VoucherUpdate(BaseModel):
    """Organizer edits a voucher. type/value may only change while the
    voucher has never been used (used_count == 0) — the route enforces
    that; this model only carries the fields. expires_at follows the same
    date-only-means-end-of-day rule as VoucherCreate. Note: there is no
    way to clear an expiry via PATCH (null means 'not provided')."""

    active: Optional[bool] = None
    max_uses: Optional[int] = None
    expires_at: Optional[ExpiresAt] = None
    label: Optional[str] = None
    type: Optional[str] = None
    value: Optional[int] = None


class VoucherResponse(BaseModel):
    id: str
    event_id: str
    code: str
    type: str
    value: Optional[int] = None
    max_uses: Optional[int] = None
    used_count: int = 0
    active: bool = True
    expires_at: Optional[str] = None
    created_by: Optional[str] = None
    created_at: Optional[str] = None
    label: Optional[str] = None


class VoucherValidateRequest(BaseModel):
    code: str


class VoucherValidateResponse(BaseModel):
    valid: bool
    type: Optional[str] = None
    value: Optional[int] = None
    amount_due: int
    discount_amount: int = 0
    message: str


class FeeQuoteRequest(BaseModel):
    """Public fee quote (issue #57): what would this registration cost?

    category_id is the organizer-configured category the player picked
    (absent = base fee). phone is the mobile number to check for member
    status (absent = non-member price). voucher_code is optional and is
    validated the same way as the voucher preview — an invalid code is
    ignored, never an error.
    """

    category_id: Optional[str] = None
    phone: Optional[str] = None
    voucher_code: Optional[str] = None


class FeeQuoteResponse(BaseModel):
    fee: int  # category price before any voucher
    amount_due: int  # what the player actually pays
    discount_amount: int = 0
    is_member: bool = False
    category_id: Optional[str] = None
    category_name: Optional[str] = None
    voucher_valid: bool = False
    voucher_type: Optional[str] = None
    voucher_value: Optional[int] = None
    message: str = ""

class PaymentOrderResponse(BaseModel):
    order_id: str
    payment_session_id: str
    order_amount: float
    order_currency: str
    # Set when the player already has a PAID order for this event: no new
    # charge was created; registration_id is set when it was completed.
    already_paid: bool = False
    registration_id: Optional[str] = None

class PaymentVerificationRequest(BaseModel):
    order_id: str
    event_id: str

class PaymentVerificationResponse(BaseModel):
    payment_status: str
    order_id: str
    order_amount: float
    transaction_id: Optional[str] = None
    # Registration completed server-side from the payload saved at order
    # creation (webhook path or this verify call). False when paid but no
    # saved payload exists (orders created before this fix) — those need
    # organizer follow-up, not another payment.
    registration_completed: bool = False
    registration_id: Optional[str] = None
    # Saved registration payload from order creation (already stored on the
    # payment order). Returned so the public success screen can render the
    # registration ticket after a gateway return, when the browser holds no
    # form state. None for orders created before the payload was saved.
    form_data: Optional[Dict[str, Any]] = None
    # Server-truth category name + member flag for the ticket (issue #57).
    # The category id in form_data is the player's pick; these are what
    # the server charged for.
    registration_category: Optional[str] = None
    is_member: Optional[bool] = None
    # Voucher code recorded on the payment order, if a voucher was used.
    # Returned for the same reason — the ticket labels voucher payments.
    voucher_code: Optional[str] = None

# Team Models
class TeamCreate(BaseModel):
    name: str
    event_id: str
    budget: int
    max_squad_size: int
    logo_url: Optional[str] = None
    color: Optional[str] = None
    admin_email: Optional[str] = None

class Team(BaseModel):
    id: str
    name: str
    event_id: str
    budget: int
    spent: int = 0
    remaining: int
    max_squad_size: int
    logo_url: Optional[str] = None
    color: Optional[str] = None
    admin_uid: Optional[str] = None
    admin_email: Optional[str] = None
    players_count: int = 0

# Player Models
class PlayerStats(BaseModel):
    matches: Optional[int] = None
    runs: Optional[int] = None
    wickets: Optional[int] = None
    # Strike rate (issue #92): the fourth stat on the player-card
    # template (e.g. 142.6). Kept as a float; formatted with one decimal
    # on the card.
    strike_rate: Optional[float] = None
    goals: Optional[int] = None
    assists: Optional[int] = None
    custom: Optional[Dict[str, Any]] = None

class PlayerCreate(BaseModel):
    name: str
    category_id: str
    base_price: int
    photo_url: Optional[str] = None
    age: Optional[int] = None
    position: Optional[str] = None
    specialty: Optional[str] = None
    stats: Optional[PlayerStats] = None
    previous_team: Optional[str] = None
    cricheroes_link: Optional[str] = None
    contact_number: Optional[str] = None
    district: Optional[str] = None
    identity_proof_url: Optional[str] = None
    is_priority: bool = False
    # Custom + non-column form fields (email, DOB, state, organizer-defined)
    extra_fields: Optional[Dict[str, Any]] = None

class Player(BaseModel):
    id: str
    name: str
    category_id: str
    base_price: int
    # Stored serial number (issue #91): unique per event, assigned at
    # approval starting from the event's serial_starting_number.
    # None for players created before the backfill ran.
    serial_number: Optional[int] = None
    current_price: Optional[int] = None
    photo_url: Optional[str] = None
    age: Optional[int] = None
    position: Optional[str] = None
    specialty: Optional[str] = None
    stats: Optional[PlayerStats] = None
    status: PlayerStatus = PlayerStatus.AVAILABLE
    sold_to_team_id: Optional[str] = None
    sold_price: Optional[int] = None
    previous_team: Optional[str] = None
    cricheroes_link: Optional[str] = None
    contact_number: Optional[str] = None
    district: Optional[str] = None
    identity_proof_url: Optional[str] = None
    is_priority: bool = False
    extra_fields: Optional[Dict[str, Any]] = None

# Public Player Registration Model
class PublicPlayerRegistration(BaseModel):
    name: str
    age: Optional[int] = None
    position: Optional[str] = None
    specialty: Optional[str] = None
    previous_team: Optional[str] = None
    cricheroes_link: Optional[str] = None
    contact_number: Optional[str] = None
    email: Optional[str] = None
    photo_url: Optional[str] = None
    district: Optional[str] = None
    identity_proof_url: Optional[str] = None
    stats: Optional[PlayerStats] = None
    payment_order_id: Optional[str] = None  # For paid registrations
    # Optional voucher code. Full vouchers (amount due 0) register directly
    # through this endpoint; partial vouchers go through create-order and
    # arrive here with payment_order_id instead.
    voucher_code: Optional[str] = None
    # Registration category id picked by the player (issue #57). The
    # server validates it against the event's configured categories; the
    # category NAME is stored on the registration/payment as the display
    # value. Server-set from the payment order / category pricing at
    # registration time.
    registration_category: Optional[str] = None
    is_member: Optional[bool] = None
    amount_paid: Optional[int] = None
    discount_amount: Optional[int] = None
    original_amount: Optional[int] = None
    # Custom + non-column fields (date_of_birth, state, organizer-defined fields)
    extra_fields: Optional[Dict[str, Any]] = None

# Approval Request Model
class ApprovalRequest(BaseModel):
    category_id: str
    base_price: int

# Bid Models
class BidCreate(BaseModel):
    player_id: str
    event_id: str
    amount: int

class Bid(BaseModel):
    id: str
    player_id: str
    event_id: str
    team_id: str
    team_name: str
    amount: int
    timestamp: str

# Auction State
class AuctionState(BaseModel):
    id: str
    event_id: str
    current_player_id: Optional[str] = None
    current_bid: Optional[int] = None
    current_team_id: Optional[str] = None
    current_team_name: Optional[str] = None
    timer_started_at: Optional[str] = None
    timer_duration: int = 60
    status: AuctionStatus = AuctionStatus.NOT_STARTED
    bid_history: List[Dict[str, Any]] = []
    # Ephemeral broadcast UI (stored in raw_firestore / firestore doc)
    last_result: Optional[Dict[str, Any]] = None
    spin: Optional[Dict[str, Any]] = None
    # Display-board mode (player card vs teams scoreboard): stored in
    # raw_firestore / firestore doc, defaults to "player" for old docs.
    display_mode: str = "player"
    # Display-board serial number (issue #91): the STORED serial_number
    # of the player on the block (assigned at approval, unique per
    # event). Replaces the computed Player N of M from issues #83/#87/#89.
    player_number: Optional[int] = None
    # Admin countdown control: {running, remaining, duration, updated_at}
    timer: Optional[Dict[str, Any]] = None

# Sponsor Models
class SponsorCreate(BaseModel):
    name: str
    description: Optional[str] = None
    logo_url: Optional[str] = None
    website: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    address: Optional[str] = None
    sponsorship_amount: Optional[int] = None
    tier: Optional[str] = 'bronze'  # platinum, gold, silver, bronze
    is_active: bool = True
    event_id: str

class Sponsor(BaseModel):
    id: str
    name: str
    description: Optional[str] = None
    logo_url: Optional[str] = None
    website: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    address: Optional[str] = None
    sponsorship_amount: Optional[int] = None
    tier: Optional[str] = 'bronze'
    is_active: bool = True
    event_id: str
    created_at: Optional[str] = None

# Match schedule generator models (issue #77)
class ScheduleGroup(BaseModel):
    name: str
    teams: List[str]

class ScheduleConditions(BaseModel):
    groups: List[ScheduleGroup]
    finals_per_group: bool = True
    matches_per_day: int = 4
    overs: int = 12
    start_date: Optional[str] = None  # YYYY-MM-DD
    days: Optional[int] = None
    # Soft preferences (issue #79) — the AI generation works with
    # these; the deterministic generator ignores them except for
    # assigning times when a day window is given.
    day_start_time: Optional[str] = None  # HH:MM
    day_end_time: Optional[str] = None  # HH:MM
    match_duration_minutes: int = 90
    min_rest_minutes: int = 30
    avoid_consecutive_matches: bool = True

class ScheduleMatch(BaseModel):
    match: int
    day: int
    date: Optional[str] = None
    group: str
    team_a: str
    team_b: str
    stage: str  # group | final
    overs: int
    start_time: Optional[str] = None  # HH:MM, when a day window is given
    end_time: Optional[str] = None  # HH:MM
    venue: Optional[str] = None  # organiser-edited fixtures may set one

class ScheduleDay(BaseModel):
    day: int
    date: Optional[str] = None
    matches: List[ScheduleMatch]

class GeneratedSchedule(BaseModel):
    conditions: ScheduleConditions
    days: List[ScheduleDay]
    total_matches: int

class SaveScheduleRequest(BaseModel):
    conditions: ScheduleConditions
    schedule: GeneratedSchedule

# Organiser-edited schedule (PUT /events/{id}/schedule): same payload
# shape, but the fixtures may diverge from the conditions — structural
# problems are refused, condition breaches return as warnings.
class UpdateScheduleRequest(SaveScheduleRequest):
    pass

class EventSchedule(BaseModel):
    id: str
    event_id: str
    conditions: ScheduleConditions
    schedule: GeneratedSchedule
    created_at: Optional[str] = None
    updated_at: Optional[str] = None
    # Set on the edited-save (PUT) response only: soft-condition
    # warnings the organiser's edit introduced, and whether matches
    # already generated from the previous schedule now disagree with
    # it (they are never rewritten silently — regenerate from the
    # matches board).
    warnings: List[str] = []
    matches_out_of_sync: bool = False
    matches_count: int = 0

class InterpretScheduleRequest(BaseModel):
    text: str

class InterpretScheduleResponse(BaseModel):
    conditions: ScheduleConditions

class GenerateAIScheduleResponse(BaseModel):
    schedule: GeneratedSchedule
    generated_by: str  # "ai" | "deterministic-fallback"
    notes: List[str] = []

# Tournament conduction request models (KGRA modules). Match records
# themselves are document-shaped dicts (see app.tournament), returned
# as-is so Postgres JSONB and Firestore documents stay identical.
class GenerateMatchesRequest(BaseModel):
    venue: Optional[str] = None
    force: bool = False

class MatchOfficials(BaseModel):
    umpire1: Optional[str] = None
    umpire2: Optional[str] = None
    scorer: Optional[str] = None
    commentator: Optional[str] = None
    streaming_operator: Optional[str] = None
    photographer: Optional[str] = None

class MatchPatchRequest(BaseModel):
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    date: Optional[str] = None
    venue: Optional[str] = None
    team_a: Optional[str] = None
    team_b: Optional[str] = None
    officials: Optional[MatchOfficials] = None

class TossRequest(BaseModel):
    winner: str
    decision: str  # "bat" | "bowl"
    recorded_by: str

class PlayingXIPlayer(BaseModel):
    id: Optional[str] = None
    name: str

class PlayingXIRequest(BaseModel):
    side: str  # "team_a" | "team_b"
    players: List[PlayingXIPlayer] = []
    locked: bool = False
    locked_by: Optional[str] = None

class ChecklistTemplateItem(BaseModel):
    key: str
    section: str
    label: str

class ChecklistTemplateRequest(BaseModel):
    items: List[ChecklistTemplateItem]

class ChecklistTickRequest(BaseModel):
    ticked_by: str
    note: Optional[str] = None

class MatchStatusRequest(BaseModel):
    status: str  # scheduled | toss | live | completed | abandoned

class InningsInput(BaseModel):
    team: str
    runs: int
    wickets: int
    overs: Union[int, float, str]  # cricket notation: 11.3 = 11 ov 3 balls

class TopBatterInput(BaseModel):
    name: str
    runs: int

class TopBowlerInput(BaseModel):
    name: str
    wickets: int

class MatchResultRequest(BaseModel):
    innings: List[InningsInput] = []
    outcome: Optional[str] = None  # "win" | "tie" | "no_result"
    man_of_match: Optional[str] = None
    top_batter: Optional[TopBatterInput] = None
    top_bowler: Optional[TopBowlerInput] = None
    result_photo_url: Optional[str] = None

class MatchAbandonRequest(BaseModel):
    reason: Optional[str] = None

# Official access (private link + PIN per official, no account).
class OfficialAccessCreateRequest(BaseModel):
    role: str  # one of app.tournament.OFFICIAL_ROLES keys

class OfficialPinVerifyRequest(BaseModel):
    pin: str

# Analytics Models
class TeamAnalytics(BaseModel):
    team_id: str
    team_name: str
    total_spent: int
    players_acquired: int
    remaining_budget: int
    category_distribution: Dict[str, int]

class AuctionAnalytics(BaseModel):
    event_id: str
    total_players: int
    sold_players: int
    unsold_players: int
    total_amount_spent: int
    highest_bid: int
    average_price: float
    teams: List[TeamAnalytics]
