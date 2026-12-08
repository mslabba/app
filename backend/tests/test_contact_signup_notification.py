"""
Signup-lead email notifications (landing redesign follow-up).

A league signup arrives through POST /api/contact with source="signup"
and must trigger an extra notification to mslabba86@gmail.com, in
addition to the admin notification to powerauction@inraylabs.com.
Plain contact messages must only notify the admin. Run:

  cd backend
  export PYTHONPATH=.
  pytest tests/test_contact_signup_notification.py -v
"""

from __future__ import annotations

import os
import sys
from unittest.mock import MagicMock, patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import email_service


def _sample_lead():
    return {
        "name": "Test Organiser",
        "email": "organiser@example.com",
        "mobile": "+919947702294",
        "organization": "Test League",
        "sport": "Cricket",
        "message": "League signup: Test League · Teams: 8",
    }


def _sent_messages(mock_smtp_cls):
    """Return the MIME messages handed to SMTP_SSL's send_message."""
    sent = []
    for call in mock_smtp_cls.return_value.__enter__.return_value.send_message.call_args_list:
        sent.append(call.args[0])
    return sent


def test_signup_lead_notification_goes_to_mslabba86():
    assert email_service.SIGNUP_NOTIFICATION_EMAIL == "mslabba86@gmail.com"
    with patch.object(email_service.smtplib, "SMTP_SSL") as mock_smtp_cls:
        mock_smtp_cls.return_value.__enter__.return_value = MagicMock()
        assert email_service.send_signup_lead_notification(_sample_lead()) is True
    messages = _sent_messages(mock_smtp_cls)
    assert len(messages) == 1
    assert messages[0]["To"] == "mslabba86@gmail.com"
    assert "New League Signup" in messages[0]["Subject"]
    assert "Test League" in messages[0]["Subject"]


def test_contact_notification_still_goes_to_admin_only():
    assert email_service.ADMIN_NOTIFICATION_EMAIL == "powerauction@inraylabs.com"
    with patch.object(email_service.smtplib, "SMTP_SSL") as mock_smtp_cls:
        mock_smtp_cls.return_value.__enter__.return_value = MagicMock()
        assert email_service.send_contact_form_notification(_sample_lead()) is True
    messages = _sent_messages(mock_smtp_cls)
    assert len(messages) == 1
    assert messages[0]["To"] == "powerauction@inraylabs.com"
    assert "New Demo Request" in messages[0]["Subject"]


def test_signup_notification_returns_false_when_smtp_fails():
    with patch.object(email_service.smtplib, "SMTP_SSL", side_effect=Exception("no network")):
        assert email_service.send_signup_lead_notification(_sample_lead()) is False
