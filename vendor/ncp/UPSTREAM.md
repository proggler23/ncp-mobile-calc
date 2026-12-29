# Upstream: NCP VGC Damage Calculator

- Repository: https://github.com/nerd-of-now/NCP-VGC-Damage-Calculator
- Branch: main
- Commit SHA: 4128d8851168ed23f299b0e5288452d200ad8513 (committer date 2026-12-24)
- Synced at: 2026-12-28T15:48:05Z
- License: MIT (see `LICENSE`, copied unmodified from upstream)

Files under `script_res/` are copied byte-for-byte from the upstream clone, except where a patch in
`vendor/ncp-patches/` is listed below. Only the data/engine scripts needed for damage computation
are vendored (list: `scripts/ncp-sync/config.ts`). The curated set lists `setdex_ncp-g9.js` /
`setdex_ncp-g10.js` are vendored as data only (never executed in the app; the upstream parity check
compares them with our movepools). Not vendored: CSS, images, other setdex files,
select2, jQuery, UI-only scripts (`switch_mode.js`, `sidebars.js`, `statuscalc.js`, `user_teams.js`,
`afd_res/*`), `legacy_scripts/`.

To refresh: `npm run ncp:sync` (see docs/MAINTENANCE.md). It re-vendors the files listed below,
rewrites this file, rebuilds the bridge maps and re-captures the golden tests.

## sha256 of vendored files

```
11148f5a28ff5a9a5b6239acf1be048baae1f389ce3d7abe07f7fc5a1c250f47  script_res/ability_data.js
8e5844ba64aa8ee874342321174f464c340d0b71318f4236c0a5fe2ab14ba294  script_res/ap_calc.js
09239085c0b76b874fd4a32ef71b063a828aca4c336a1c4868626592e1abfb38  script_res/cooldown_za.js
95438a8cfb53f577f19bdf9bd083540c6118d8dea5dcdf256276248d51afd7dd  script_res/damage_MASTER.js
91a03edd19805b3d101e0a37231e87573b03a0f08a28966fdec97c73ba9c9f2c  script_res/damage_SV.js
88f02cee4ab8d82bbe5868b4a9a52938d70b4a10c1a307649816521fd9cb41fa  script_res/damage_dpp.js
0fce3678275ceede0b300e4c0c7f6f25479a4a81b790b744aa68b4ff6b58bc2a  script_res/damage_gsc.js
2a475880d911f643e8fd7cb2c3b7c0409ccef1b7168522d4ae5c54419233429c  script_res/damage_rby.js
209e32d4e728248ff3aa696bfb56a6a4226cce6c84d967d7cede103cd8a9236f  script_res/damage_rse.js
6634f1695b2eb9caa16505f7fa9bd3fcb632deaeef336b27d80b2752d7da24c5  script_res/damage_xy.js
3fc6bc778abae8d8589b946cab94cfbcc30e227f4123139ecd7c90587fbef417  script_res/item_data.js
42487c88108fde388e6a97d844ad95fd80e1823e316a1e2d55c300f6456a9a32  script_res/ko_chance.js
49a48a382cf17765d912bef6731db3aef5905461a9ee48030a2539f355c8fe4f  script_res/move_data.js
90e978355e20254adac006980e20c9ba0a3d9bd7d1a5866dea76a5439e1bea3d  script_res/move_data_za.js
7adc03e1df3acc26a1cb790155c2b1983eb2e954b12ad6f793a17cd5ac56f8d3  script_res/nature_data.js
e04d36974a35ed275d1375749bf3ccbf737226147de465727ebedeb10cc17b1b  script_res/pokedex.js
5ab1ecda4405f7c3d4a8c11a3e8631316f5874944aaac570ef21b63d648a5a5b  script_res/setdex_ncp-g10.js
5b4979b856bfc9a1de65cc06df2cdb079ac66838549dddb126322ef937e679ed  script_res/setdex_ncp-g9.js
4e0cfd94e6796c137a9ba6cce28724927c2db37c746136574a86ac24c208a15b  script_res/stat_data.js
f1fe4ab101d4a7ae13aa2d21658490df0924d1e3bf8ee19c2ea1870bcb36927a  script_res/type_data.js
```
