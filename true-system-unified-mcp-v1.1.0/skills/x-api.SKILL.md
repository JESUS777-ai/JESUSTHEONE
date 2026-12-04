---
name: x-api
description: "Guide for X (Twitter) API v2 authentication, posting tweets, media upload, filtered stream, and full-archive search. Use when the user asks about X API, Twitter API, OAuth 1.0a, Bearer tokens, posting tweets, media upload, filtered stream, or historical search."
type: workflow
lifecycle: active
---

# X API

Practical guide for the X API v2.

## Authentication

| Method | Header | Best for |
|--------|--------|----------|
| OAuth 2.0 Bearer | `Authorization: Bearer <token>` | Read endpoints, some user context |
| OAuth 1.0a | `Authorization: OAuth oauth_consumer_key=...` | Posting, media upload, user actions |

**Required credentials for OAuth 1.0a:**
- Consumer Key + Consumer Secret
- Access Token + Access Token Secret

Obtain them at https://developer.x.com or https://console.x.com

## Posting a Tweet

```python
from requests_oauthlib import OAuth1Session

oauth = OAuth1Session(consumer_key, client_secret=consumer_secret,
                      resource_owner_key=access_token,
                      resource_owner_secret=access_token_secret)

response = oauth.post(
    "https://api.twitter.com/2/tweets",
    json={"text": "Hello world"}
)
```

## Media Upload

1. Upload to v1.1 endpoint → get `media_id`
2. Attach `media_id` in the v2 tweet payload

```python
with open("image.jpg", "rb") as f:
    upload = oauth.post(
        "https://upload.twitter.com/1.1/media/upload.json",
        files={"media": f}
    )
media_id = upload.json()["media_id_string"]

oauth.post(
    "https://api.twitter.com/2/tweets",
    json={"text": "With image", "media": {"media_ids": [media_id]}}
)
```

## Filtered Stream (Pro+)

- `POST /2/tweets/search/stream/rules` — add/delete rules
- `GET /2/tweets/search/stream` — connect and receive matching tweets

## Full-Archive Search

`GET /2/tweets/search/all` (Academic / Enterprise)

Key params: `query`, `start_time`, `end_time`, `max_results`, `next_token`

## Constraints

- Free tier has very limited write access
- Never store or request real credentials in chat
- Media upload still uses the v1.1 endpoint
- Filtered stream and full-archive require paid/higher access
