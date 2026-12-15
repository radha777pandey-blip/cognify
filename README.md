# Cognify

Cognify is a Node.js + Express application using MySQL and the Google Gemini API.

## Run locally

1. Install Node.js (LTS) and MySQL.
2. Create a MySQL database named `learnmate` (or set `DB_NAME` to another database you created).
3. Copy `.env.example` to `.env` and fill in your own credentials.
4. Install dependencies and start the app:

   ```bash
   npm ci
   npm start
   ```

5. Open `http://localhost:3000`.

The application calls `initDatabase()` during startup and creates its application tables in the configured database. The database server and database itself must already exist and be reachable.

## Environment variables

- `DB_HOST`: MySQL host
- `DB_USER`: MySQL username
- `DB_PASSWORD`: MySQL password
- `DB_NAME`: Existing MySQL database name (defaults to `learnmate`)
- `PORT`: Port supplied by the hosting platform (defaults to `3000`)
- `GEMINI_API_KEY`: Google Gemini API key

Never commit `.env` or publish API keys / database credentials.

## Hosting checklist

- Deploy this folder as one Node.js service.
- Configure all environment variables in the hosting provider's dashboard.
- Provision a managed MySQL database that is reachable from the deployed service; set `DB_HOST`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` to its connection details.
- Set `GEMINI_API_KEY` as a secret environment variable.
- Use `npm ci` for installation and `npm start` as the start command.
- Confirm the provider's Node.js runtime is compatible with the dependencies.
- Test signup, signin, assessment generation, history, and recommendations after deployment.

This cleaned archive intentionally excludes `.env`, `node_modules`, and all Git metadata. Keep your existing repository's outer `.git` folder separately if you want to preserve commit history while replacing the duplicated working tree.
