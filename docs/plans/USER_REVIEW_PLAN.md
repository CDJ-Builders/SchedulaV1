# SchedulaV1: User Review Feature Implementation Plan

Repo: https://github.com/CDJ-Builders/SchedulaV1 (branch `main`)

## Goal

Add a **"Leave a Review"** button to the footer. Clicking it opens a popup where a **logged-in** user can write a review (max **600 characters**) that is saved directly to the database.

## Requirements

1. "Leave a Review" button in the footer, with a **suitable SVG icon** similar to the other footer elements.
2. The button opens a popup (modal) containing a review form.
3. The popup **matches the existing footer popups** (markup, classes, animation, open/close behavior).
4. The input field **matches the system's existing input fields** (font, border, radius, focus and error states).
5. Reviews are limited to **600 characters**, enforced in the browser, the API, and the database.
6. The feature is **only accessible to logged-in users**, in both the UI and the API.
7. Reviews are sent directly to the database (a new `reviews` table, with migrations).
8. **Out of scope:** the admin page for viewing or moderating reviews, and any public display of reviews.

## Step 0: Discovery (do this before writing any code)

This plan was written without access to the repo source, so every file name below is a placeholder. First, read the real code and note:

1. **Footer:** where it lives (shared partial or duplicated across HTML pages) and how its existing links and buttons are built, including their icons.
2. **Footer icons:** how the existing footer SVG icons are written (inline vs. sprite, `viewBox`, width and height, `stroke` vs. `fill`, stroke width, `currentColor` usage, wrapper classes, hover styles).
3. **Footer popups:** every popup opened from the footer. Note the overlay, container, header, close button, open/close JS, animation, z-index, and any accessibility handling. These are the source of truth for the new popup.
4. **Input fields:** the class names or CSS variables used by the system's inputs (login, schedule forms, etc.). Note the label, focus, error, and disabled styles.
5. **Auth state:** how the frontend knows whether the user is logged in (existing session state or helper) and how API requests attach the access token. Also note how the backend verifies it (auth middleware name and what it puts on `req`).
6. **Migrations:** how the repo handles them (plain `.sql` files, a runner like `node-pg-migrate`, or manual runs on Neon), and the exact type of `users.id`.
7. **Route conventions:** one existing authenticated POST route, to copy its validation, error shape, and DB pool usage.

Follow the repo's existing conventions everywhere. Do not introduce new libraries, patterns, or styling systems unless noted below.

## 1. Database migration

File name and format follow the repo's existing convention (for example `00X_create_reviews`).

**Up**

```sql
CREATE TABLE reviews (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,  -- match users.id type (INT or UUID)
  content     TEXT NOT NULL,
  status      VARCHAR(20) NOT NULL DEFAULT 'pending',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT reviews_content_length
    CHECK (char_length(btrim(content)) BETWEEN 1 AND 600),
  CONSTRAINT reviews_status_valid
    CHECK (status IN ('pending', 'approved', 'rejected'))
);

CREATE INDEX idx_reviews_created_at ON reviews (created_at DESC);
CREATE INDEX idx_reviews_user_id ON reviews (user_id);
```

**Down**

```sql
DROP TABLE IF EXISTS reviews;
```

Notes:

- `user_id` must match the real type of `users.id`, or the foreign key fails.
- `user_id` is always set by the API (login required). It is nullable only so that deleting an account keeps the review but removes the link to the person (`ON DELETE SET NULL`). Use `ON DELETE CASCADE` instead if reviews should be deleted with the account.
- `status` is there so the future admin page can approve or reject reviews without another migration. Remove it if not wanted.
- `char_length` counts characters, not bytes.

## 2. API

**`POST /api/reviews`**, as a new route file following the repo's route structure, mounted in the app entry.

- **Auth:** Required. Use the existing auth middleware. Return `401` if there is no valid session. Take `user_id` from the verified token or session, **never from the request body**.
- **Validation:**
  - `content` must be a string.
  - Trim it.
  - Reject it if it's empty after trimming.
  - Reject it if it's over 600 characters.
  - Count characters with `[...content].length`, not `.length`, so emoji and multi-byte characters count the same way as Postgres `char_length`.
  - Define a single constant `REVIEW_MAX_LENGTH = 600` and reuse it.
- **Insert (parameterized only):**

  ```sql
  INSERT INTO reviews (user_id, content) VALUES ($1, $2) RETURNING id, created_at;
  ```

- **Responses:**
  - `201` on success.
  - `400` for validation errors, with a readable message.
  - `401` when not logged in.
  - `429` when rate limited.
  - `500` for a generic error with no DB details leaked.
- **Rate limiting:** Use `express-rate-limit`, keyed by `user_id` where possible, for example 3 reviews per hour per user.
- **Storage:** Store the raw text and don't strip HTML. Any future admin page must render reviews with `textContent` or escape them.
- **Vercel:** If the backend runs serverless there, reuse the existing pooled Neon connection pattern.

## 3. Frontend

### 3.1 Footer button and icon

- Add a **"Leave a Review"** button to the footer, styled like the existing footer links or buttons.
- It must be **rendered or visible only when the user is logged in**. For logged-out visitors, hide it entirely rather than showing a disabled button.
- Use the existing auth state in the frontend. **Do not add a new `/api/user-session` call** just for this button.
- Update the button's visibility when the user logs in or out, without needing a page refresh, if the app supports that elsewhere.
- If the footer is duplicated across several HTML files, add the button to each, or to the shared partial if one exists.

**Icon**

- Create a suitable **inline SVG icon** that visually matches the other footer icons. For example, a speech bubble with a star or pencil, or a simple message/feedback icon.
- Match the existing icons exactly in:
  - size (width and height),
  - `viewBox`,
  - stroke width and linecap/linejoin (or fill, if the others are filled),
  - use of `currentColor`,
  - wrapper classes,
  - hover, focus, and transition behavior,
  - spacing relative to the label.
- Mark the SVG `aria-hidden="true"` and `focusable="false"` since the button has a text label (unless the existing icons do it differently, in which case follow them).

### 3.2 Review popup

- **Reuse the existing footer popups' markup, CSS classes, and open/close function.** Do not write new modal CSS beyond tiny additions.
- Contents:
  - Title: "Leave a Review".
  - A short helper line.
  - A `<textarea>` using the same field class as the system inputs, with a proper `<label>`.
  - A live character counter showing `0 / 600`.
  - Submit and Cancel buttons using the existing button classes.
- **Textarea:** Set `maxlength="600"` as the first guard. The counter updates on `input`. Style it with the existing muted text color, changing to the existing warning or error color near the limit (for example at 560 or more characters).
- **Submit button:** Disabled while the text is empty or whitespace-only, and while a request is in flight.
- **States:**
  - Submitting: the button shows a loading label.
  - Success: show a thank-you message and close (or let the user close), then reset the form.
  - Error: show an inline message in the existing error style. A `429` shows a friendly "please try again later" message.
  - `401`: the session expired. Show a message and follow the app's existing re-login behavior, and don't lose the typed text.
- **Reset:** The textarea and counter clear when the popup closes after a successful submit.
- **Accessibility:** Follow the existing popups. At minimum, Esc, backdrop click, and the close button all close it. Focus moves into the textarea on open and returns to the footer button on close.
- **Request:**

  ```js
  fetch('/api/reviews', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', /* existing auth header or credentials pattern */ },
    body: JSON.stringify({ content })
  });
  ```

  Attach auth the same way other authenticated requests in the app do.

## 4. File checklist

| Area | Change |
|---|---|
| Migrations | New `reviews` up/down migration |
| Backend routes | New reviews route (auth required) and mount in the app entry |
| Backend validation | Shared constant `REVIEW_MAX_LENGTH = 600` |
| Footer HTML | "Leave a Review" button with SVG icon, plus popup markup |
| CSS | Only small additions (counter, success state, icon alignment), reusing existing classes |
| Frontend JS | Auth-based visibility, open/close, counter, submit, error and success handling |
| Docs | Add the endpoint and table to the README or API docs |

## 5. Testing and acceptance criteria

**Auth**
- Logged out: the footer button is not visible, and `POST /api/reviews` returns `401`.
- Logged in: the button is visible and opens the popup.
- The stored `user_id` always equals the authenticated user, even if the request body includes a different `user_id`.
- An expired session during submit shows a clear message and keeps the typed text.

**Length**
- 1 to 600 characters saves, and a row appears in Neon.
- Empty or whitespace-only text is blocked in the UI, and rejected with `400` if sent directly.
- Typing or pasting past 600 characters is capped in the UI.
- A direct API call with 601 characters returns `400`.
- A direct SQL insert with 601 characters fails on the `CHECK` constraint.
- Emoji and multi-byte text at exactly 600 characters pass in all three layers.

**Rate limit**
- The fourth submission within the window returns `429` and shows a friendly message.

**Visual**
- The popup looks identical in structure and style to the existing footer popups, at desktop and mobile widths.
- The textarea matches the system inputs in font, border, radius, and focus state.
- The new icon is indistinguishable in style from the other footer icons (size, stroke, color, hover).

**Migration**
- The down script cleanly removes the table, and the up script runs on a fresh database.

## Out of scope (for now)

- Admin page for viewing and moderating reviews.
- Public display of reviews.
- Star ratings (can be added later as a nullable column).
