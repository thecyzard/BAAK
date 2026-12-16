# BAAK GROUP – persistent SEO prerendering

This build layer uses the existing `index.html` render functions and current site styling. It does not create a second design system or replace the Admin/Supabase application.

## What happens during each Vercel deployment

1. `npm run build` copies the existing public files into `dist/`.
2. The build reads the current published `baak_site_data` row from Supabase (`id=primary`) using the same public anon key already used by the website.
3. Chromium opens the existing site for each public route and captures the rendered HTML after the current page renderer and SEO metadata have run.
4. The build creates route HTML from the sitemap and all public company records in the published Supabase payload. The two existing construction division routes are also rendered.
5. `sitemap.xml` and the company-page section in `llms.txt` are refreshed from the same published company records.
6. The original SPA scripts remain in each page. Visitors retain the existing client-side behavior, theme, navigation, forms, Admin and Realtime behavior.

## One-time Vercel/Supabase connection for automatic refresh after Admin publishing

A normal Admin save updates Supabase Realtime but does not itself run a Vercel build. To keep crawler HTML synchronized after future Admin content changes, configure one database webhook once:

1. In Vercel, create a Deploy Hook for the production branch and copy its URL.
2. In Supabase Dashboard, open Database → Webhooks and create a webhook for table `public.baak_site_data`, event `UPDATE` (and `INSERT` if the row may be recreated).
3. Set the webhook URL to the Vercel Deploy Hook URL. Do not put the hook URL in `index.html`, `llms.txt`, or any public file.
4. Save/publish a test Admin content change and confirm a Vercel deployment starts. The next build reads the newest `id=primary` payload and regenerates all pages.

This webhook is a one-time dashboard configuration, not a code edit for each new company or content update. Keep the existing Vercel production branch unchanged.

## Important safeguards

- If Supabase cannot be reached during build, the build warns and uses the built-in public defaults rather than failing deployment. Check the build log if the latest Admin content is missing from a crawl snapshot.
- The generated pages are based on the public `baak_site_data` payload. Do not place private customer submissions, subscriber records, credentials, or admin-only data in that payload.
- A new company added through Admin is included automatically on the next build if it has a public `slug` and is not one of the two internal construction divisions (`builders`, `building-materials`).
- A brand-new page type still needs a route renderer in `index.html` and its canonical route in `sitemap.xml`; the build system then prerenders it automatically. Existing pages and company records do not need separate hand-written HTML files.
- No theme, typography, spacing, layout, or page content has been rewritten by this build layer.
