# Installing Dune Edu at the school

Everything runs on one computer at the school. Marks, attendance and sign-ins never leave it.

**Needs:** a computer that stays on during school hours (8 GB RAM is plenty for one school), Docker with Compose,
and a fixed address on the school network so teachers can open it from their phones and laptops.

## 1. First install

```
git clone -b phase1-school-pilot https://github.com/metafounder10/dune_v1.git
git clone -b phase1-school-pilot https://github.com/metafounder10/dune_edu.git
cd dune_edu/deploy
cp .env.example .env        # change every value marked CHANGE, and set SCHOOL_NAME and TENANT_ID
docker compose up -d --build
```

`dune_v1` is a private repo, so this computer needs a GitHub sign-in that can read it (for example `gh auth login`).
Without one, clone both folders on a laptop that has access and copy them over.

The first build downloads about 1 GB and takes a few minutes. Open `http://<this computer's address>:8080`.
The two repos must sit side by side (the engine is built from `../../dune_v1`).

To make secret values for `.env`, run `openssl rand -hex 24` once for each.

**Check the install** before anyone uses it:

```
docker compose ps                       # db shows (healthy); dune and app show Up
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/    # 200
```

Then open the address from a teacher's phone on the school Wi-Fi. If the computer opens it but phones can't,
the computer's firewall is blocking port 8080.

## 2. The first sign-ins

There are no demo accounts in an install. Sign-ins come in two layers:

- **metadatum super admins** look after the install: they add schools, make each school's principal and correspondent
  sign-ins, reset those passwords, switch a sign-in or a whole school off, and read the change log of who added or changed whom.
  They can't open students, marks, attendance or Ask Dune. Their accounts are kept in their own table in the app's
  database, apart from every school's sign-ins.
- **School sign-ins** (principal, correspondent, teachers, parents) belong to one school and see only that school.

Make the first super admin on the install machine:

```
docker compose exec app python -m app.platform_admin "Mr. A. Example" --username aexample
```

It prints a temporary password. Open `http://<this computer>:8080/platform`, sign in and pick a password of at least
10 characters. More super admins are added from the console's **Super admins** page.
A super admin who loses their password: `docker compose exec app python -m app.platform_admin --reset aexample`.

In the console, **Add a school** takes the school's name, a short school code such as `sunrise-vellore`, and the
principal's and correspondent's names. It shows their sign-in slips to print. The school code is what staff and
parents type at sign-in when the install holds more than one school; with a single school nobody needs it.

The older route still works as a fallback, for example when no super admin is set up yet:

```
docker compose exec app python -m app.first_admin "Mrs. S. Principal" --title Principal --school sunrise-vellore
```

## 3. Get the school ready

Signed in as the principal, open **Set up**. The go-live checklist shows what is left:

1. School details and the school year (working days, first and last day).
2. Holidays for the year. The register stays closed on those days.
3. Classes and their groups (Maths-Bio, Maths-CS, Pure Science, Commerce).
4. Starting lists from Excel or CSV, in this order: teachers, students, subject teachers, parents.
   Each list has a **Download Excel template** button with the right columns and a "How to fill" sheet.
   Every file is checked first and nothing is saved until you press Save. A class that isn't set up,
   or a subject that the class's group doesn't take, is refused rather than guessed.
5. Class teachers and exams on **School**.
6. Teacher sign-ins in one go, with slips to print. Parent sign-ins come from the parents list.

Everyone signs in with the temporary password on their slip and chooses their own.

Usernames:
- **Parents:** their 10-digit mobile number, written any way (+91, spaces, a leading 0 all work).
  One sign-in per mobile, so brothers and sisters share it. With no mobile on the list, `p` + the child's admission number.
- **Teachers:** their staff code, e.g. `t014`.
- **Principal / correspondent:** `principal` and `correspondent`.

## 4. Backups

```
./backup.sh
```

saves the engine database and the sign-ins to `deploy/backups/` and keeps 30 days. Run it daily with cron, for example
at 7:30 pm:

```
30 19 * * *  /path/to/dune_edu/deploy/backup.sh >> /path/to/dune_edu/deploy/backups/backup.log 2>&1
```

Copy `deploy/backups/` to a USB drive or a second machine every week, so a disk failure doesn't take the backups too.

To put a backup back (this replaces everything entered since):

```
./restore.sh backups/dune-20270115-1930.dump backups/signins-20270115-1930.db
```

## 5. Updates

```
cd dune_v1 && git pull && cd ../dune_edu && git pull
cd deploy && ./backup.sh && docker compose up -d --build
```

## Good to know

- Only the app's port (8080) is open. The database and engine are reachable only inside Docker.
- `.env` holds the secrets. Keep it private, and keep a copy somewhere safe. A new install restoring old backups must use the same `TENANT_ID`.
- Lost a slip or forgot a password? The principal or correspondent resets it on **School › Sign-ins** and prints a new slip.
  Passwords are never sent by SMS or email.
- If the principal and the correspondent both forget theirs, a super admin gives a new one from the school's page in the
  console. Teachers and parents always go to their school office.
- Each school's **School › Change log** shows who added, switched off or reset which sign-in; the console shows it for every school.
- Five wrong passwords in a row pause that username for 15 minutes.
- Changing or resetting a password signs that person out on every other phone and computer.
- `python scripts/role_check.py http://localhost:8080` walks every role on the **sample** school only (it adds people), then re-seed.
