# Small programs at Supabase

`own-sign-in` gives the icon on the home screen of an iPhone a sign-in of its own. It needs no settings: Supabase gives it the keys.

It isn't put there by a merge. After a change, deploy it with the Supabase connector (`deploy_edge_function`), with `verify_jwt` off, because it checks the sign-in itself, also with the newer keys.
