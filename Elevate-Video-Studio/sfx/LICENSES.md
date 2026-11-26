# Subtitle sound effects

Agents can put one of these on any subtitle line, timed to a word they choose.
Each file is trimmed from `elevateContent/elevate-reels/audio/sfx` (to at most
about 1.8 s, leading silence removed, faded out, loudness-normalised, mono).
The studio starts each sound slightly early so its loudest moment lands on
the word; the `peak` values in `js/vs-engine.js` (WORD_SFX) hold those offsets.

All sources are from Pixabay Sound Effects, under the Pixabay Content License,
which allows commercial use without attribution.

| File | Source in elevate-reels |
|---|---|
| whoosh.mp3 | whoosh_soft_01.mp3 |
| swish.mp3 | needle_swish_01.mp3 |
| morph.mp3 | morph_whoosh_01.mp3 |
| paper.mp3 | paper_swish_01.mp3 (0.6–2.2 s) |
| pop.mp3 | pop_soft_01.mp3 |
| bounce.mp3 | pop_bounce_01.mp3 |
| tap.mp3 | tap_soft_01.mp3 |
| pen.mp3 | pen-click.mp3 |
| pin.mp3 | pin-drop.mp3 |
| message.mp3 | message_sent_01.mp3 |
| chime.mp3 | success_chime_01.mp3 (from 0.2 s) |
| cash.mp3 | cash-register.mp3 (0.4–1.6 s) |
| stamp.mp3 | stamp.mp3 (from 0.45 s) |
| door.mp3 | door-open-soft.mp3 (from 0.15 s) |
| impact.mp3 | impact_low_01.mp3 |
| seatbelt.mp3 | seatbelt-click.mp3 |
| tick.mp3 | clock_tick_fast_01.mp3 |
| typing.mp3 | typing_keys_01.mp3 (0.2–1.7 s) |
| signal.mp3 | turn-signal.mp3 (0.2–1.6 s) |

Left out on purpose: buzzer_soft_01 (sounds like an error), riser_short_01
(10 s build-up), book_drop_01 (two drops 2 s apart), clock_tick_01 and the
long typing/turn-signal originals (trimmed versions above instead).
