# Upstream: NCP VGC Damage Calculator

- Repository: https://github.com/nerd-of-now/NCP-VGC-Damage-Calculator
- Branch: main
- Commit SHA: 32a5ca2de59f8e104b06e96d122f89d35f6f76be (committer date 2026-11-23)
- Synced at: 2026-11-30T18:38:24Z
- License: MIT (see `LICENSE`, copied unmodified from upstream)

Files under `script_res/` are copied byte-for-byte from the upstream clone, except where a patch in
`vendor/ncp-patches/` is listed below. Only the data/engine scripts needed for damage computation
are vendored (list: `scripts/ncp-sync/config.ts`). Not vendored: CSS, images, setdex files,
select2, jQuery, UI-only scripts (`switch_mode.js`, `sidebars.js`, `statuscalc.js`,
`afd_res/*`), `legacy_scripts/`.

To refresh: `npm run ncp:sync` (see docs/MAINTENANCE.md). It re-vendors the files listed below,
rewrites this file, rebuilds the bridge maps and re-captures the golden tests.

## sha256 of vendored files

```
7f5e71f5204f92f441d13324367426cd38745a98658e50c60d1e8bb2cadebddd  script_res/ability_data.js
20311a1320cd5eac8ab3f5c95c4dba8581e90f72eb3689c8ed8558cd2575536a  script_res/ap_calc.js
09239085c0b76b874fd4a32ef71b063a828aca4c336a1c4868626592e1abfb38  script_res/cooldown_za.js
75c88c7029835c3443213a439f98f38f9c1eec71b8866d97795aad84b593d6ee  script_res/damage_MASTER.js
91a03edd19805b3d101e0a37231e87573b03a0f08a28966fdec97c73ba9c9f2c  script_res/damage_SV.js
a7481d2ef311115797da6fa9322a10526ddf41a6dc81e1041dfce0f979f77db3  script_res/damage_dpp.js
0fce3678275ceede0b300e4c0c7f6f25479a4a81b790b744aa68b4ff6b58bc2a  script_res/damage_gsc.js
2a475880d911f643e8fd7cb2c3b7c0409ccef1b7168522d4ae5c54419233429c  script_res/damage_rby.js
209e32d4e728248ff3aa696bfb56a6a4226cce6c84d967d7cede103cd8a9236f  script_res/damage_rse.js
6634f1695b2eb9caa16505f7fa9bd3fcb632deaeef336b27d80b2752d7da24c5  script_res/damage_xy.js
ad83982245c4583e7cf812f0b430ef67f4cf5692c4a7076c75febd7f87e2c248  script_res/item_data.js
42487c88108fde388e6a97d844ad95fd80e1823e316a1e2d55c300f6456a9a32  script_res/ko_chance.js
a37c7f624011c07a7d6620b74bca46a3da8faa684c2e7bea6d50235a033209ec  script_res/move_data.js
90e978355e20254adac006980e20c9ba0a3d9bd7d1a5866dea76a5439e1bea3d  script_res/move_data_za.js
7adc03e1df3acc26a1cb790155c2b1983eb2e954b12ad6f793a17cd5ac56f8d3  script_res/nature_data.js
6b7d97c0dccf1ccf594df84d5918459bd4c6a1311496e3b7f7cfffb5dc69ec63  script_res/pokedex.js
4e0cfd94e6796c137a9ba6cce28724927c2db37c746136574a86ac24c208a15b  script_res/stat_data.js
f1fe4ab101d4a7ae13aa2d21658490df0924d1e3bf8ee19c2ea1870bcb36927a  script_res/type_data.js
```
