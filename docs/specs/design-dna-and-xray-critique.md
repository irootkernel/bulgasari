# Design DNA Math (OKLCH & APCA `0.0.98G-4g`), Archetypes, and 7-Point Designer X-Ray

*(Target Stage 1 `v0.1.0` normative contract; implementation tracked under `EPIC-002` and `EPIC-003` in [`docs/roadmap/README.md`](../roadmap/README.md).)*

`bulgasari` contains **zero embedded LLM calls**. Every token extraction and aesthetic critique finding is computed from exact perceptual-color equations and DOM/Computed-CSS bounding-box geometry.

## 1. Normative Color-Science Equations (`src/dna/color.ts`)

### 1.1 sRGB -> Linear sRGB -> OKLab -> OKLCH

Given 8-bit sRGB channels $R_8, G_8, B_8 \in [0, 255]$, normalize $c = C_8 / 255$:

1. **Inverse sRGB companding (`srgbToLinear`):**
   - If $c \le 0.04045$: $c_{\text{lin}} = c / 12.92$
   - Else: $c_{\text{lin}} = ((c + 0.055) / 1.055)^{2.4}$
2. **Linear sRGB $(r, g, b)$ to cone response $(l, m, s)$ via cube root (`Math.cbrt`):**
   - $l = \sqrt[3]{0.4122214708 \cdot r + 0.5363325363 \cdot g + 0.0514459929 \cdot b}$
   - $m = \sqrt[3]{0.2119034982 \cdot r + 0.6806995451 \cdot g + 0.1073969566 \cdot b}$
   - $s = \sqrt[3]{0.0883024619 \cdot r + 0.2817188376 \cdot g + 0.6299787005 \cdot b}$
3. **OKLab $(L, a, b)$ and cylindrical OKLCH $(L, C, h^\circ)$:**
   - $L = 0.2104542553 \cdot l + 0.7936177850 \cdot m - 0.0040720468 \cdot s$ ($L \in [0, 1]$)
   - $a = 1.9779984951 \cdot l - 2.4285922050 \cdot m + 0.4505937099 \cdot s$
   - $b = 0.0259040371 \cdot l + 0.7827717662 \cdot m - 0.8086757660 \cdot s$
   - $C = \sqrt{a^2 + b^2}$
   - $h = (\operatorname{atan2}(b, a) \cdot 180 / \pi + 360) \bmod 360$ (treat $C < 0.0001$ as achromatic with $h = 0$)
   - Euclidean perceptual color distance: $\Delta E_{\text{OK}} = \sqrt{(L_1 - L_2)^2 + (a_1 - a_2)^2 + (b_1 - b_2)^2}$.

### 1.2 APCA Perceptual Lightness Contrast (`Lc`, SAPC-4g / `0.0.98G-4g`)

1. **Alpha compositing & screen luminance (`Y`):**
   - Composite semi-transparent foreground `rgba(Rf, Gf, Bf, alpha)` over the effective ancestor opaque background surface RGB before measuring luminance.
   - Using `mainTRC = 2.4` on $s_R = R_8 / 255$, $s_G = G_8 / 255$, $s_B = B_8 / 255$:
     $$Y = 0.2126729 \cdot s_R^{2.4} + 0.7151522 \cdot s_G^{2.4} + 0.0721750 \cdot s_B^{2.4}$$
2. **Soft black clamp (`blkThrs = 0.022`, `blkClmp = 1.414`):**
   - For each of $Y_{\text{txt}}$ and $Y_{\text{bg}}$: if $Y < 0.022$, replace $Y \leftarrow Y + (0.022 - Y)^{1.414}$.
3. **Polarity & `Lc` output (`deltaYmin = 0.0005`, `loClip = 0.1`, `loBoWoffset = 0.027`):**
   - If $|Y_{\text{bg}} - Y_{\text{txt}}| < 0.0005$: return $L_c = 0$.
   - **Normal polarity (`BoW`, dark text on light surface, $Y_{\text{bg}} > Y_{\text{txt}}$):**
     $S_{\text{apc}} = (Y_{\text{bg}}^{0.56} - Y_{\text{txt}}^{0.57}) \times 1.14$. If $S_{\text{apc}} < 0.1$, $L_c = 0$; else $L_c = (S_{\text{apc}} - 0.027) \times 100$.
   - **Reverse polarity (`WoB`, light text on dark surface, $Y_{\text{bg}} \le Y_{\text{txt}}$):**
     $S_{\text{apc}} = (Y_{\text{bg}}^{0.65} - Y_{\text{txt}}^{0.62}) \times 1.14$. If $S_{\text{apc}} > -0.1$, $L_c = 0$; else $L_c = (S_{\text{apc}} + 0.027) \times 100$.
4. **Reference sanity vectors (asserted in `tests/unit/`):**
   - Pure black `#000000` on pure white `#ffffff` -> $L_c \approx +106.04$ (`|Lc| >= 105`).
   - Pure white `#ffffff` on pure black `#000000` -> $L_c \approx -107.88$ (`|Lc| >= 107`).
   - Equal colors `#777777` on `#777777` -> $L_c = 0$.

## 2. Four Built-In Archetype Token Presets (`src/dna/archetypes.ts`)

| Archetype ID | Surface OKLCH $L$ (Light `canvas / card1 / card2` · Dark `canvas / card1 / card2`) | Base Body / Type Ratio / Numeric | Spacing Grid (`px`) | Concentric Radii (`control / card / modal`) |
| --- | --- | --- | --- | --- |
| `cockpit-dense` | Light `0.980 / 0.995 / 1.000` · Dark `0.155 / 0.195 / 0.235` | `13px`, `1.20` minor-third, `tabular-nums` mandatory | `[4, 8, 12, 16, 24, 32]` | `6px / 12px / 16px` |
| `consumer-clean` | Light `0.975 / 1.000 / 1.000` · Dark `0.145 / 0.190 / 0.230` | `15px`, `1.25` major-third, `tabular-nums` on metrics | `[4, 8, 12, 16, 24, 32, 48]` | `8px / 16px / 24px` |
| `editorial-calm` | Light `0.968 / 0.990 / 1.000` · Dark `0.160 / 0.200 / 0.240` | `16px`, `1.333` perfect-fourth, `line-height >= 1.60` | `[8, 16, 24, 32, 48, 64]` | `4px / 12px / 20px` |
| `game-tactile` | Light `0.950 / 0.985 / 1.000` · Dark `0.130 / 0.180 / 0.235` | `15px`, `1.25` major-third, `tabular-nums` on HUD | `[4, 8, 12, 16, 24, 32]` | `10px / 18px / 28px` |

## 3. Quantitative Thresholds for the 7 Designer X-Ray Rules (`src/critique/`)

| Rule ID | Category | Quantitative Trigger & Severity Threshold |
| --- | --- | --- |
| `XRAY-001` | `spacing_radius_entropy` | Visible container `padding` or flex/grid `gap` (`> 2px`) deviating `> 1px` from `spacing_grid_px` (`warning`; `blocking` when `>= 3` violations or `--strict`), OR nested rounded child (`0 < R_inner < 999px` pill exemption, `R_outer > 0`) where `R_inner > max(0, R_outer - inner_offset) + 2px` (`blocking`). |
| `XRAY-002` | `hierarchy_cta_dominance` | `> 1` visible high-chroma filled primary CTA button (`C >= 0.08`, non-ghost/outline) within the same primary viewport fold or modal (`blocking`), OR visible `H1`/`H2` with computed `font-size < 1.15 * base_px` (`blocking`). |
| `XRAY-003` | `apca_and_dark_inversion` | Body copy (`< 18px`, weight `< 700`) with `|Lc| < 45` (`blocking`) or `45 <= |Lc| < 60` (`warning`); large/bold text (`>= 24px` or `>= 18.5px` weight `>= 700`) or interactive control label with `|Lc| < 45` (`blocking`); OR dark-mode elevated child card (`L_parent < 0.35`) rendered darker than parent (`L_child < L_parent - 0.01`, `blocking`). Disabled (`disabled` / `aria-disabled="true"`) elements are exempt. |
| `XRAY-004` | `optical_alignment_jitter` | Visible sibling cards, inputs, or buttons sharing a row or column whose top/left bounding-box edges differ by `0.5px < |delta| <= 4.0px` (`warning`; `blocking` under `--strict`). |
| `XRAY-005` | `korean_typography_hygiene` | Visible text containing Hangul syllables (`[\uAC00-\uD7A3]`) spanning `>= 2` rendered lines (`clientHeight > 1.8 * lineHeight`) where `word-break` is not `keep-all` (`blocking`), `lineHeight / fontSize < min_hangul_line_height` (`1.35`, `warning`), or a multi-line heading's final visual line contains a 1-syllable Hangul orphan (`warning`). |
| `XRAY-006` | `content_stress_overflow` | Unintended horizontal/vertical overflow (`scrollWidth > clientWidth + 1` on non-scrollable containers, `blocking`), clipped single-line text lacking `text-overflow: ellipsis` (`blocking`), or sibling cards in a multi-column CSS Grid row differing in height by `> 2px` (`warning`). |
| `XRAY-007` | `off_token_slop_blocker` | Computed surface/accent color exceeding `color_tolerance_de_ok` (`0.02`) from all declared token palette stops (`warning`), or unapproved boilerplate purple-blue AI-slop hex/gradient stops (`#6366f1`, `#8b5cf6`, `#a855f7`, `#3b82f6` within $\Delta E_{\text{OK}} \le 0.03$ when absent from tokens, `blocking`). |

## 4. Multi-Variant Studio Cartesian Matrix (`bulgasari variants`)

`variants.yaml` declares `2..4` variants (`id`, `label`, `entry_html` or `url`), viewports (default Desktop `1440×900` and Mobile `390×844`), themes (`["light", "dark"]`), and UI states (`["default", "loading", "empty", "error", "long-text"]` driven via query/hash or `data-bulgasari-state` attribute injection). All captures freeze CSS transitions/animations (`prefers-reduced-motion: reduce` + injected animation-pause stylesheet) and wait for `document.fonts.ready`.
