# DDVS Prototype — How to run (front-end only, mock data)

1. Install Node.js 20 or newer (https://nodejs.org) — pick the LTS version.
2. Unzip this folder, open a terminal inside `DDVS_Prototype`.
3. Install dependencies (once, needs internet):
       npm install
4. Start the prototype:
       npm run dev
5. Open the address shown in the terminal (http://localhost:8443).

To present offline (faster and steadier than `npm run dev`):
       npm run build
       npm run preview
   Then open the address `preview` prints (usually http://localhost:4173). `preview` only works after `build` has run.
