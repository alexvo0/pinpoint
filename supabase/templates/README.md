# The email to sign in

Supabase sends it, and its text is pasted there by hand: Authentication, Emails, in both "Magic link or OTP" and "Confirm sign up".
`sign-in.html` is that text, the subject is `{{ .Token }} is your Pinpoint code`.
The length of the code (Authentication, Sign In / Providers, Email) is 6, the same as `CODE_LENGTH` in `src/lib/email-code.ts`.
