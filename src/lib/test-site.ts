/**
 * Test site (staging): a second copy of AMS, deployed from the `dev` branch with its own database, so new features
 * can be tried before they reach the live site. Turned on with AMS_TEST_SITE=1 in that app's environment.
 * On the test site nothing reaches real people or the live backups: emails are held (or all sent to
 * TEST_SITE_MAIL_TO), phone notifications are off, Google Drive backup is off. Live data is copied in from
 * Settings → Test site (needs LIVE_DATABASE_URL); live photos and files are read from UPLOAD_READ_FALLBACK.
 */
export const isTestSite = () => process.env.AMS_TEST_SITE === "1";
/** Where the test site sends every email instead of the real person (empty = emails are held). */
export const testMailTo = () => process.env.TEST_SITE_MAIL_TO?.trim() || null;
