# UI Context

## Theme

Dark only. No light mode, which keeps the build small and suits phones watched in the evening. The language is a calm scoreboard: near-black blue backgrounds, layered surfaces, one bright accent for "live", and amber for anything stale or uncertain. The score is the heaviest element on screen and is never covered. Status is always shown with text and an icon as well as colour.

Design for a 360 px wide phone first. Add the two-column layout at 1024 px and above.

## Colors

All components must use these tokens. No hardcoded hex values in components. Measured ratios are listed in `apps/web/src/index.css`. Check contrast with a tool before finalising: body text needs at least 4.5:1 and large text and UI icons at least 3:1.

| Role | CSS Variable | Value |
| --- | --- | --- |
| Page background | `--bg-page` (Tailwind `page`; never `base`, which clashes with `text-base`) | `#080F1D` |
| Surface (cards) | `--bg-surface` | `#111D30` |
| Raised surface | `--bg-raised` | `#1B2A42` |
| Primary text | `--text-primary` | `#F1F5F9` |
| Muted text | `--text-muted` | `#94A3B8` |
| Primary accent (live, actions) | `--accent-primary` | `#2DD4BF` |
| Text on accent | `--text-on-accent` | `#04130E` |
| Border and icons | `--border-default` | `#64748B` |
| Focus ring | `--focus-ring` | `#8AB4FF` |
| Error | `--state-error` | `#FF7A7A` |
| Success | `--state-success` | `#3DDC97` |
| Warning (stale, reconnecting) | `--state-warning` | `#F5B942` |
| Info (catching up) | `--state-info` | `#7DB2FF` |
| Wicket highlight | `--event-wicket` | `#FB526D` |
| Boundary highlight | `--event-boundary` | `#F5B942` |

## Typography

| Role | Font | Variable |
| --- | --- | --- |
| UI text | System stack: `system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Devanagari", "Noto Sans Tamil", sans-serif` | `--font-sans` |
| Numbers and code | `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` | `--font-mono` |

- Use system fonts so the PWA works offline and Indian scripts in chat render correctly. No web font downloads.
- Scores and overs use `font-variant-numeric: tabular-nums` so digits do not jitter as they change.
- Score: 32 to 40 px bold. Section titles: 16 to 18 px semibold. Body: 15 to 16 px. Captions: 12 to 13 px, never below 12.
- Respect the user's text size setting; do not set fixed pixel heights on text containers.

## Border Radius

| Context | Class |
| --- | --- |
| Inline chips, badges, buttons | `rounded-md` |
| Cards and panels | `rounded-xl` |
| Bottom sheets and modals (top corners) | `rounded-t-2xl` |
| Avatars and status dots | `rounded-full` |

## Component Library

Tailwind CSS only. No component library, so every component is small and explainable. Build these shared pieces in `apps/web/src/components/`: `ScoreHeader`, `StatusBadge`, `BallRow`, `CommentaryLine`, `Tabs`, `BottomSheet`, `PredictionCard`, `TrackerBar`, `Leaderboard`, `ChatList`, `ChatInput`, `AskPanel`, `EvidenceList`, `CatchUpCard`, `ReplayBox`, `EmptyState`, `ErrorState`, `Skeleton`.

## Layout Patterns

- **Mobile:** one column. A sticky scoreboard (score, overs, run rate, status badge) stays at the top at all times, with the tabs (Balls, Predict, Chat, Ask, Leaders) directly under it in the same sticky block. Nothing is fixed at the bottom, so nothing covers the score or the newest ball (changed Sat 26 Dec 2026 by the author's redesign brief).
- **Sheets:** sign-up, replay and panels open as a bottom sheet with a visible close button and drag handle. They leave at least the score header visible above them. Nothing covers the score or the newest ball.
- **Desktop (1024 px and up):** left column is the ball feed, right column holds tabs for chat, Ask, predictions and leaderboard. The score header spans the top.
- **Replay box:** an inline box directly under the score header. It starts only when the fan taps it, never automatically, and has a Skip button.
- **Chat pop-ups (optional):** a strip of at most 3 messages under the header, off by default, with a toggle, and only for moderated messages.
- **Status badge states:** `Live` (green dot, text), `Reconnecting` (amber, spinner icon, text, last update time), `Catching up` (blue, progress text), `Stale` (amber, clock icon, "Score as of 14.2"). The last real score is never replaced by a guess.
- **Simulated label:** a visible "Simulated match" tag near the header.
- **Catch-up card:** appears under the header only when a wicket, four, six, milestone or innings change was missed. It is dismissible and the same moments stay in the feed.
- **Empty, loading, error:** every list and panel has a skeleton while loading, a friendly empty state, and an error state with a retry button.
- **Touch targets:** at least 44 by 44 px.

## Motion

- Keep motion short (under 200 ms) and purposeful: a new ball slides in, a wicket flashes once.
- Under `prefers-reduced-motion`, remove sliding and flashing and use an instant change.
- No autoplay audio or video. Replay animations start only on tap.

## Accessibility

- Visible focus ring using `--focus-ring` on every interactive element. Full keyboard operation.
- The score region and feed use polite live regions. Announce wickets, boundaries, over completion and connection changes. Do not announce every chat message or every dot ball.
- Status and events never rely on colour alone.
- Bottom sheets trap focus, close on Escape and return focus to the opener.
- Form fields have labels and error text tied to the field.
- Text meets contrast targets in the Colors section.

## Icons

Lucide React, stroke-based icons only, imported individually. Sizes: `h-4 w-4` inline, `h-5 w-5` in buttons and tabs. Icons that carry meaning (status, wicket) also have an accessible text label; decorative icons use `aria-hidden`.
