# העלאת QUIZPOP לשרת Oracle Always Free

המסלול הזה נותן שרת שעבד 24/7, בלי שינה ובלי הגבלת בקשות, עם HTTPS אמיתי.
ברגע שהשרת קיים — אני מעלה את הקבצים, מתקין, בודק ומעדכן את הקישור ב־QR.

## מה צריך ממך (פעם אחת, ~15 דקות)

### 1. פתיחת חשבון
- להיכנס ל־https://signup.cloud.oracle.com
- לבחור **Home Region** קרוב לישראל: אם יש **Israel Central (Jerusalem)** — מעולה. אחרת **Germany Central (Frankfurt)**.
  (אפשר לשנות רק בפתיחת החשבון — זה חשוב לטבלת השהיה.)
- כרטיס אשראי נדרש ל**אימות בלבד**. במסלול Always Free לא מחייבים.

### 2. יצירת שרת
בתפריט: **Compute → Instances → Create instance**
- **Name:** `quizpop`
- **Image:** Canonical Ubuntu 24.04
- **Shape:**
  - מומלץ: **Ampere → VM.Standard.A1.Flex**, ‏**2 OCPU / 12 GB** (זה הגבול החינמי).
  - אם כתוב "Out of capacity" — בחר **VM.Standard.E2.1.Micro** (AMD, גם חינמי, מספיק בהחלט).
- **Add SSH keys:** בחר **Paste public key** והדבק את המפתח שאני שולח לך בהודעה.
- **Public IPv4 address:** Assign a public IPv4 address — כן.
- **Boot volume:** להשאיר ברירת מחדל.
- לוחץ **Create** ומחכה שהסטטוס יהיה **Running**.

### 3. פתיחת פורטים 80/443
באותו VCN (Networking → Virtual Cloud Networks → ה־VCN שנוצר → Security Lists → Default Security List):
- **Add Ingress Rule**:
  - Source CIDR: `0.0.0.0/0`
  - IP Protocol: `TCP`
  - Destination Port Range: `80`
- עוד חוק כזה בדיוק עם `443`.
פורט 22 (SSH) כבר פתוח כברירת מחדל.

> חשוב: בלי שני החוקים האלה האתר לא יקבל תעודת HTTPS.

### 4. שמירת ה־IP
ב־Instance → **Attached VNICs** → Public IP → **Edit** → בחר **Reserved public IP**.
ככה הכתובת לא משתנה גם אחרי כיבוי/הדלקה, והקישור ל־QR נשאר קבוע.

### 5. לשלוח לי את ה־Public IP
זה הכל. אני ממשיך משם:
- מעלה את החבילה (`quizpop-oracle-deploy.tar.gz`).
- מריץ `sudo bash deploy/oracle/setup.sh`.
- מתקין Node 22 + Caddy, מגדיר שירות שרץ תמיד, ומפעיל HTTPS.
- בודק `/api/health` מקומית ומהאינטרנט, ומוודא 0 שגיאות.
- מוסר לך את הכתובת הקבועה (בצורה `https://<ip-with-dashes>.sslip.io`).

## מה הסקריפט עושה
1. מתקין Node.js 22 ו־Caddy.
2. מתקין את תלויות השרת (הקליינט מגיע כבר בנוי).
3. יוצר שירות systemd בשם `quizpop` עם `Restart=always`.
4. מגדיר reverse proxy + תעודת TLS אוטומטית דרך `sslip.io` (בלי צורך בדומיין בתשלום).
5. פותח את הפורטים המקומיים 80/443 ומוודא שהאתר עולה.

## אם משהו נתקע
- לוגים: `journalctl -u quizpop -n 100 --no-pager`
- בדיקת אפליקציה: `curl http://127.0.0.1:3001/api/health`
- בדיקת HTTPS: `curl -I https://<host>`
- אם התעודה לא מונפקת: לוודא שפורטים 80/443 פתוחים גם ב־Security List וגם מקומית, ואז `sudo systemctl restart caddy`.

## חלופה מהירה (אם לא רוצים כרטיס אשראי)
Render Free + GitHub + פינג שומר-ערנות. זה עובד, אבל השרת נרדם אחרי 15 דקות
הפסקה ועלול להתאתחל באמצע אירוע — לכן Oracle עדיף לאירוע חי.
