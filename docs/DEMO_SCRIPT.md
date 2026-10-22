# SceneMate: demo script (2:45)

## Before starting

From the repository root, run `npm run dev` and open <http://127.0.0.1:5173>. Wait for **MCP connected**. The default seed includes two labeled demo profiles, shown below the primary heading, a 45-minute availability and target, required captions, and the soft theme “lighthearted.”

Do not describe catalog entries or their availability as real streaming listings. No video or hosted demo is included in this source tree.

## Timed walkthrough

**0:00–0:25 — The shared problem**

“A household has 45 minutes, captions are mandatory, and the viewers have different stated genre interests: one likes Family and Comedy, the other Science Fiction and Mystery. A lighthearted theme is a preference—not a rule that can screen out everything else.”

Point to both visible profile chips and the hard-constraint inputs. Mention that profiles are demonstrations until edited and saved in **Edit household preferences**.

**0:25–1:05 — Let Harmony find a compromise**

Submit the default request. Show **Paper Comet** at the top. Open its participant-fit details: it matches one stated genre for both viewers (50% fit each). Contrast **Small Town Orbit**: it matches one viewer fully, but not the other's stated genres. Explain that the larger weakest-participant weight makes the more balanced result win in this example.

Point out the 45-minute runtime, verified captions, age rating, score, and balanced fit. Expand **Score breakdown** for the point components. “Lighthearted” does not appear in Paper Comet's metadata, so its theme component is zero and the trade-off is explicit.

**1:05–1:35 — Compare**

Select Paper Comet and Small Town Orbit using the comparison checkboxes. Read the consensus scores and trade-offs side by side. Emphasize that the score uses only stated genres and catalog metadata; it does not predict whether anyone will enjoy a title.

**1:35–2:00 — Show the actual protocol**

Expand **MCP activity**, then expand the `recommend_viewing` entry. Point to the request arguments, success status, readable tool response, and structured participant fit and score breakdown. The UI renders that server response; it does not compute a second ranking.

**2:00–2:25 — Confirm and persist**

Choose **Review watchlist addition**, inspect the pending title, then explicitly confirm. Show the `create_watchlist` MCP response in **MCP activity** and the saved watchlist. Reload and show the title remains.

**2:25–2:45 — Close**

“SceneMate is a local, fictional-catalog demo. Its MCP workflow and deterministic consensus logic are tested. Optional S3 storage is implemented and mock-tested, but has not been live-verified against AWS.”

## If the live demo misbehaves

- Check `http://127.0.0.1:5173/health`; restart `npm run dev` if unavailable.
- If local saved state is unwanted, set `SCENEMATE_DATA_FILE` to a fresh temporary path before starting the server.
- If fewer than two recommendations appear, raise available time or review the age/accessibility requirements; theme is soft, while time, age, and explicitly required accessibility are hard constraints.
