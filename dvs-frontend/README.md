# DVS Frontend (Next.js)

## Local Run
1. Install dependencies:

   npm install

2. Configure env:

   copy .env.local.example .env.local

3. Run dev server:

   npm run dev

## Pages
- /: landing page
- /verify: verification input
- /verify/[documentId]: verification result
- /login: institution login
- /dashboard/documents/new: document registration form

## Notes
- Access token from login is stored in localStorage as dvs_access_token.
- This is a baseline UI; role-aware dashboard navigation can be expanded next.
