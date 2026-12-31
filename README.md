# 民以食為天

A private food map for friends. This repository holds only the app's code. Places, notes, ratings and accounts are kept in a Supabase database that only approved members can read.

- `index.html`, `portal.js`: the app, and its registration and login
- `config.js`: the database address and its publishable key, which is meant to be public
- `setup.sql`: the database tables and access rules, run once in a new Supabase project
- `hk-*.json`: the Hong Kong street map and place list, built from Overture Maps data, © OpenStreetMap contributors and Overture Maps Foundation
- `supabase.js`: the Supabase JavaScript library (MIT licence)

Never put the Supabase secret key, or anyone's places or emails, in this repository.
