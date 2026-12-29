# Inventory Software

By Evergreen Logics. Products, product inventory, inventory reports, cleaning reports and brands.
React + TypeScript pages, one Netlify Function for the server, Netlify Database for the data.

## Start on this computer

```powershell
cd D:\Boriel-Vita\Inventory-Software
npm install
npm run dev
```

Open http://127.0.0.1:5173/. Only this computer can open it, so there is no password.
Its data is in the `data` folder and is separate from the data online.

## Put it on Netlify

1. **GitHub:** create a new **private** repository and push this folder to it. `data/` and `.env` are left out on purpose.
2. **Netlify:** Add new project → Import an existing project → GitHub → choose the repository. The settings come from `netlify.toml`.
3. **Password:** before deploying, add the environment variable `APP_PASSWORD` with 8 letters or more. Do not reuse a password.
   Until it is set, the site opens for nobody.
4. **Deploy.** Netlify creates the database by itself. It needs a credit-based plan; the Free plan is one.
5. **Data:** open the site, sign in, choose **Backup → Restore a backup** and pick `data/upload-this-to-netlify.json`.

Changing `APP_PASSWORD` needs a new deploy, and signs everyone out.
Dragging the folder onto the Netlify page does not work: the server part would be missing.

## Backups

**Backup → Download backup** saves all data and logos in one JSON file. Do it every week. Restoring replaces everything.

## Parts

| Folder | What it does |
| --- | --- |
| `src` | The pages, and the Excel files (made in the browser) |
| `shared` | Fields and their rules, exact quantities, stock and reports; used by the pages and the server |
| `server` | `actions.ts`: every change to the data. `handler.ts`: the API and the password. `storage.ts`: where data is kept |
| `netlify` | The function, and the table the data is kept in |
| `tests` | `npm test` |

## Good to know

* All data is one JSON document. Each save checks that nobody saved in between, and otherwise starts again with the newest data.
* Stock is always the sum of the movements, which are never edited. Correct a mistake with an *Adjust* movement.
* Every page loads the whole document. This suits a small team and tens of thousands of movements, not millions.
* Everyone shares one password, so the software does not record who made a change.
* Ten wrong passwords from one address stop sign-in from there for 15 minutes.
