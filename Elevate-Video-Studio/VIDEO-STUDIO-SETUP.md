# Elevate Estates — Scene Video Studio

Agents build a listing Reel from scene templates (Intro → rooms → terrace → view → CTA). The studio stitches the clips into one branded 1080×1920 video with your music, sound effects and transitions, then sends it to you for approval.

- **studio.html**: the agent app (sign in, pick a template, add listing details and clips, add a voiceover, preview, submit, see "My videos")
- **studio-admin.html**: your admin page (review queue, template editor, sound/effects library, agents)

## Files → website repo

Copy everything into the site's public folder and keep the structure:

```
studio.html
studio-admin.html
css/vs-studio.css
js/vs-engine.js      ← render engine (scenes, transitions, audio mix, export)
js/vs-supa.js        ← Supabase auth/REST/storage (no SDK, like the rest of the site)
js/vs-brand.js       ← Elevate logos embedded
supabase/video-studio.sql   ← run once in Supabase, no need to deploy it
```

If the site already has `css/` or `js/` folders, the files can sit next to the existing ones because every filename starts with `vs-`.

## One-time setup (≈10 min)

1. **Database.** In Supabase (the website project), go to SQL Editor, paste `supabase/video-studio.sql` and click Run. It creates three tables, two storage buckets (`vs-assets` public, `vs-renders` private), the security rules, and three starter templates: Signature Tour, Quick 15s and Commercial Space.
2. **Keys.** At the top of `js/vs-supa.js`, set `url` and `anonKey` to the same values that `data.js` uses.
3. **Make yourself admin.** Create your user under Authentication → Users → Add user, then run:
   ```sql
   update vs_agents set role = 'admin'
   where user_id = (select id from auth.users where email = 'YOUR-EMAIL');
   ```
4. **Add agents.** For each agent: Authentication → Users → Add user (email + password, tick *Auto confirm*). They show up automatically under Admin → Agents, where you set their name, area and WhatsApp. The WhatsApp number pre-fills their end card.
5. **Auth URL.** Under Authentication → URL Configuration, set the Site URL to `https://elevateestateslb.com` so password-reset emails link back correctly.
6. Push to GitHub. Vercel deploys it to `elevateestateslb.com/studio.html` (agents) and `/studio-admin.html` (you). You can add a link to `studio-admin.html` from `admin.html`.

## Making templates

Go to Admin → Templates, then Edit or + New template. For each scene you can set:

| Setting | Options |
|---|---|
| Kind | **Clip** (agent uploads), **Title card**, **Ending (template)** (both generated from the listing) |
| Seconds | how long the scene lasts |
| Comes in with | Fade · Slide up · Brand wipe · Soft zoom · Light leak · Cut, or any transition clip you upload |
| Sound | Soft swoosh · Chime · Shimmer · Pop (built in), or any sound file you upload |
| On screen | Nothing · Caption · **Listing card** (sale/rent badge, area, price, beds/baths/m²/terrace, ref block) · **Agent name + CTA line** |
| Keep clip voice | the clip's own sound is kept and the music ducks under it (for the agent talking to camera) |
| Full clip | the scene lasts as long as the agent's clip, up to the seconds you set |
| Camera | Slow push-in or still |
| Required | whether the agent must fill the scene before submitting |

At the template level you set:
- **Default music**, plus **"Agents can also choose"**. Tick 2+ tracks and agents get a music picker with ▶ previews, with your default preselected. Leave them unticked to always use the default. Music loops, fades out at the end, and ducks under the voiceover.
- **Default caption language**: Arabic or English. Every scene has an English and an Arabic caption field. Agents can switch language per video, and captions they haven't edited follow the switch.
- Voiceover (Off / Optional / Required), music volume, and "Keep clip sound".

**Arabic mode** puts everything in Almarai, right-to-left: scene captions, للبيع / للإيجار badge, property type (شقة، فيلا…), specs (3 غرف نوم · 2 حمّام · 180 m²), the رقم المرجع block and the CTA. The logo bug moves top-right. Prices, m² and the ELV reference stay in Latin letters and Western digits, as the brand guide says.

Upload your own files in **Sounds & effects** and they appear in the dropdowns:
- **Music**: MP3/M4A/WAV. Use royalty-free or licensed tracks, since these get posted publicly
- **Sound effects**: short MP3/WAV, played when a scene starts
- **Transition clips**: MP4/WebM, 9:16, 0.5–2s. They're layered with a *screen* blend, so black areas disappear. Light leaks, film burns and brand wipes on black work best.

**Every starter template ends the same way:** first the agent's **Call to action (you on camera)**, a required clip with their voice kept, their name and area on a lower third, and the CTA line above it (“ابعتلي رقم المرجع على واتساب”). Then the **Ending (template)**, your branded card with the logo, tagline, ref block, the agent's WhatsApp and the website. Use “+ Agent CTA (on camera)” to add the same scene to new templates.

A template stays hidden from agents until you tick **Active**. The Duplicate button lets you make variations quickly.

## Approval flow

| Status | Who sets it | What the agent sees |
|---|---|---|
| Pending review | agent submits | waiting |
| Changes requested | you (note required) | the note, plus a **Fix & resubmit** button |
| Approved | you | **Download** (on phones this opens the share sheet, so they can save to Photos or post) |
| Rejected | you | closed |

Agents can't approve their own videos; the database blocks it. Each agent only sees their own videos.

## Good to know

- **Rendering happens on the agent's phone or laptop**, in real time: a 30-second video takes about 30 seconds. The screen has to stay open while it renders (the studio asks the phone to stay awake where it can). There's no server cost.
- **Only the finished video is stored**, about 5–10 MB for a 25–30s Reel. Raw clips stay on the agent's phone. With "Fix & resubmit", the agent re-adds clips if they've closed the page.
- **Free Supabase plan**: 1 GB of storage holds roughly 120–150 finished videos. Download approved videos and periodically delete old ones from Review → Delete, or move to Pro ($25/mo, 100 GB).
- **Output format**: H.264 MP4 at 1080×1920 / 30fps. Safari and desktop Chrome/Edge use AAC audio. Some Android Chrome builds use Opus audio inside the MP4, which plays everywhere including Instagram uploads. If a phone only records WebM, the file is still accepted. Convert it with CapCut if Instagram refuses it.
- **iPhone clips (HEVC)** work in Safari on iPhone and Mac. On other browsers, agents set Camera → Formats → *Most Compatible*, or use Safari.
- Captions typed in Arabic switch to Almarai automatically and lay out right-to-left.
