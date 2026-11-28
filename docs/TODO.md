# Schedula TODO

## Production launch follow-up

- [ ] Create and verify the initial production super admin after confirming the production schema is current. Use a unique strong password and the interactive prompt; never save the password in deployment settings.
- [ ] Finish Render and Vercel configuration described in [the deployment plan](plans/DEPLOYMENT_PLAN.md): set secrets, deploy SchedulaML before the API, set the frontend origin, and confirm proxy behavior from observed client IPs.
- [ ] Run live smoke checks after provider setup: login, a database-backed API action, and a SchedulaML recommendation through the frontend.

## Code and documentation cleanup

- [x] Add the local HTML asset checker and remove verified unused backend exports.
- [x] Consolidate backend informational logging and add the down migration for shared schedule visibility.
- [ ] Finish frontend API and UI helper consolidation, selector audit, and remaining documentation and comment cleanup.
