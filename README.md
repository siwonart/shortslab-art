# ShortsLab / 쇼츠공장

Korean AI image and video generation MVP for YouTube Shorts, Instagram Reels, ad images, and short-form creators.

## Deploy

Create a new GitHub repository named `shortslab-art`, push this folder, then connect it to a new Netlify project.

Do not attach `shortslab.art` to the existing `siwonart.kr` Netlify project.

## Netlify Environment Variables

```text
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_ASSET_BUCKET=shortslab-generated-assets
SHORTSLAB_ASSETS_TABLE=shortslab_generated_assets
```

Video providers are prepared but not enabled for unpaid users.

```text
SEEDANCE_API_KEY=
KLING_API_KEY=
VEO_API_KEY=
```

## Supabase

Run:

```text
supabase/generated_assets.sql
```

This creates:

- `shortslab_generated_assets`
- `shortslab-generated-assets` storage bucket

## Operator

Operated by SiwonArt.
