# Khaled Hassan Supermarket

Node.js 20 + Express 4 app. Serves the storefront and the API, stores data in PostgreSQL (Neon free tier works).

## Run
    npm install
    ADMIN_PASSWORD=yourpassword DATABASE_URL=postgres://... npm start

## Environment variables
- `DATABASE_URL` (required in production): PostgreSQL connection string. If unset, a local SQLite file (`data.sqlite`) is used. For local testing only; hosts like Render lose local files on restart.
- `ADMIN_USER`: admin username (default `admin`).
- `ADMIN_PASSWORD` (required): admin password. After you change it in the admin panel, the new one is stored in the database and this value is ignored.
- `NODE_ENV=production`: makes the session cookie Secure (HTTPS only).
- `SESSION_SECRET` (optional): secret for session cookies. Derived from the other settings if unset.
- `PORT`: set by the host. Default 3000.
- `SQLITE_FILE` (optional): SQLite file path in fallback mode.

Admin panel: `/mk-admin-7f3c9`. Tables are created on first boot, with six default categories.
When you get a domain, update it in `public/sitemap.xml`, `public/robots.txt` and the canonical link in `public/index.html`.
