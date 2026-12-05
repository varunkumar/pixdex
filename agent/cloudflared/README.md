# Cloudflare Tunnel for originals

This tunnel lets the site get original photos from your computer. You need a Cloudflare account with a domain.

## Set up the tunnel

1. Install `cloudflared`, for example `brew install cloudflared`.
2. Log in and create the tunnel:

   ```bash
   cloudflared tunnel login
   cloudflared tunnel create pixdex-originals
   ```

   The command prints a tunnel ID. It writes credentials to `~/.cloudflared/<TUNNEL_ID>.json`.

3. In `agent/cloudflared/config.yml`, replace both `<TUNNEL_ID>` values and `<your-domain>`.
4. Route DNS to the tunnel:

   ```bash
   cloudflared tunnel route dns pixdex-originals pixdex-originals.<your-domain>
   ```

5. Set `ORIGINALS_TOKEN` in `agent/.env` to a random secret.
6. Set two Pages secrets, for production and preview: `ORIGINALS_TOKEN` (the same value) and
   `ORIGINALS_BASE_URL=https://pixdex-originals.<your-domain>`.
7. For local development, put the same two values in the root `.env`.

The browser requests only `/api/originals/:id`. The server side sends the token.

## Optional: Access service token

This adds a second lock on the hostname.

1. In Zero Trust, create a service token (Access > Service auth). Copy the Client ID and Client Secret. The secret
   shows once.
2. Set `ACCESS_CLIENT_ID` and `ACCESS_CLIENT_SECRET` as Pages secrets, and in the root `.env`.
3. Create a self-hosted Access application for `pixdex-originals.<your-domain>`. Its policy action is Service Auth,
   with that token. Do not add an email policy.

> [!IMPORTANT]
> Set the secrets before you turn on the Access application. The proxy sends the headers only if both are present.

## Run it

Both processes must run on the computer that has the photos.

```bash
# terminal 1, from agent/
npm run dev -- serve-originals

# terminal 2, from the repository root
cloudflared tunnel --config agent/cloudflared/config.yml run pixdex-originals
```

If one of them is off, "View original" does not work for local photos. This is expected.
