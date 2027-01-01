#![cfg_attr(target_os = "android", allow(dead_code, unused_imports))]

use std::net::IpAddr;
use std::time::Duration;

const MAX_ICS_BYTES: usize = 10 * 1024 * 1024;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(12);

fn normalize_feed_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Enter a calendar .ics URL.".into());
    }
    let normalized = if trimmed.len() >= 9 && trimmed[..9].eq_ignore_ascii_case("webcal://") {
        format!("https://{}", &trimmed[9..])
    } else if trimmed.len() >= 10 && trimmed[..10].eq_ignore_ascii_case("webcals://") {
        format!("https://{}", &trimmed[10..])
    } else {
        trimmed.to_string()
    };

    if !normalized.starts_with("https://") {
        return Err("Calendar URL must use https:// or webcal://.".into());
    }
    if normalized.len() > 2048 {
        return Err("Calendar URL is too long.".into());
    }
    Ok(normalized)
}

fn is_blocked_host(host: &str) -> bool {
    let lower = host.trim().to_ascii_lowercase();
    if lower.is_empty()
        || lower == "localhost"
        || lower.ends_with(".localhost")
        || lower.ends_with(".local")
        || lower.ends_with(".internal")
    {
        return true;
    }

    if let Ok(ip) = lower.trim_matches(['[', ']']).parse::<IpAddr>() {
        return match ip {
            IpAddr::V4(v4) => {
                v4.is_loopback()
                    || v4.is_private()
                    || v4.is_link_local()
                    || v4.is_unspecified()
                    || v4.is_broadcast()
            }
            IpAddr::V6(v6) => {
                v6.is_loopback()
                    || v6.is_unspecified()
                    || (v6.segments()[0] & 0xfe00) == 0xfc00
                    || (v6.segments()[0] & 0xffc0) == 0xfe80
            }
        };
    }

    false
}

fn validate_url_host(raw: &str) -> Result<(), String> {
    let after_scheme = raw
        .strip_prefix("https://")
        .ok_or_else(|| "Calendar URL must use https://.".to_string())?;
    let authority = after_scheme
        .split(['/', '?', '#'])
        .next()
        .unwrap_or_default();
    let host_port = authority.rsplit('@').next().unwrap_or(authority);
    let host = if host_port.starts_with('[') {
        host_port
            .split(']')
            .next()
            .map(|s| s.trim_start_matches('['))
            .unwrap_or_default()
    } else {
        host_port.split(':').next().unwrap_or_default()
    };

    if is_blocked_host(host) {
        return Err("Local or private network calendar URLs are not allowed.".into());
    }
    Ok(())
}

/// Fetches an external `.ics` calendar feed natively in Rust to bypass WebView CORS
/// restrictions for Google Calendar, Apple iCloud Calendar, Outlook, and other providers.
#[tauri::command]
pub async fn fetch_ical_feed(url: String) -> Result<String, String> {
    // Guard Android: reqwest 0.13 uses `rustls-platform-verifier`, which panics/aborts on
    // Android without JNI verifier initialization.
    #[cfg(target_os = "android")]
    {
        let _ = url;
        return Err("External .ics calendar sync is not yet supported on Android.".into());
    }
    #[cfg(not(target_os = "android"))]
    {
        let normalized = normalize_feed_url(&url)?;
        validate_url_host(&normalized)?;

        let client = reqwest::Client::builder()
            .timeout(REQUEST_TIMEOUT)
            .user_agent("Threadboard-CalendarSync/1.0")
            .redirect(reqwest::redirect::Policy::custom(|attempt| {
                if attempt.previous().len() >= 4 {
                    return attempt.error("Too many redirects while fetching calendar feed.");
                }
                let target = attempt.url().as_str();
                if !target.starts_with("https://") || validate_url_host(target).is_err() {
                    return attempt.error("Blocked unsafe redirect target.");
                }
                attempt.follow()
            }))
            .build()
            .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

        let response = client
            .get(&normalized)
            .header("Accept", "text/calendar, text/plain;q=0.9, */*;q=0.5")
            .send()
            .await
            .map_err(|e| {
                if e.is_timeout() {
                    "Timed out reaching calendar server. Check your connection and try again."
                        .to_string()
                } else {
                    format!("Could not reach calendar feed: {e}")
                }
            })?;

        if !response.status().is_success() {
            return Err(format!(
            "Calendar server returned HTTP {}. Check that your secret .ics address is still valid.",
            response.status().as_u16()
        ));
        }

        if let Some(len) = response.content_length() {
            if len as usize > MAX_ICS_BYTES {
                return Err("Calendar feed exceeds the 10 MB size limit.".into());
            }
        }

        let bytes = response
            .bytes()
            .await
            .map_err(|e| format!("Failed reading calendar feed: {e}"))?;

        if bytes.len() > MAX_ICS_BYTES {
            return Err("Calendar feed exceeds the 10 MB size limit.".into());
        }

        let text = String::from_utf8_lossy(&bytes).into_owned();
        if !text.contains("BEGIN:VCALENDAR") {
            return Err(
            "This link did not return a valid .ics calendar file. Make sure you copied the secret iCal / .ics address."
                .into(),
        );
        }

        Ok(text)
    }
}
