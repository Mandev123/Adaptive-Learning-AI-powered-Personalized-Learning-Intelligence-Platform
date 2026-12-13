"""Transactional email sender for Forgot Password 6-digit OTP verification."""

from __future__ import annotations

from email.message import EmailMessage
import smtplib
import ssl

from app.core.config import Settings


def send_otp_email(to_email: str, otp_code: str, display_name: str, settings: Settings) -> tuple[bool, str]:
    """Send a 6-digit password-reset OTP via SMTP when configured.

    Returns `(sent, detail)`. When SMTP is not configured, returns `(False, reason)`
    truthfully rather than pretending an email was dispatched.
    """
    host = settings.smtp_host.strip()
    user = settings.smtp_user.strip()
    password = settings.smtp_pass.strip()
    if not host or not user or not password:
        return False, "SMTP credentials not configured on backend."

    sender = settings.smtp_from.strip() or user
    msg = EmailMessage()
    msg["Subject"] = f"LEARNMIND AI Password Reset OTP: {otp_code}"
    msg["From"] = sender
    msg["To"] = to_email
    msg.set_content(
        f"Hello {display_name or 'Learner'},\n\n"
        f"Your 6-digit password reset OTP for LEARNMIND AI is: {otp_code}\n"
        f"This OTP expires in 10 minutes.\n\n"
        f"If you did not request a password reset, you can safely ignore this email.\n"
    )

    try:
        context = ssl.create_default_context()
        if int(settings.smtp_port) == 465:
            with smtplib.SMTP_SSL(host, int(settings.smtp_port), timeout=12, context=context) as server:
                server.login(user, password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(host, int(settings.smtp_port), timeout=12) as server:
                server.ehlo()
                server.starttls(context=context)
                server.ehlo()
                server.login(user, password)
                server.send_message(msg)
        return True, f"OTP sent via SMTP ({host}) to {to_email}."
    except Exception as exc:
        return False, f"SMTP delivery failed: {exc}"
