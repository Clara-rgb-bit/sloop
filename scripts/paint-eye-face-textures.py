#!/usr/bin/env python3
"""
High-definition eye & facial texture compositor for Sloop 11-character GLBs (Pass 5).
Golden-ratio semi-realistic portrait eyes inside the dedicated 120x120 right-hand UV strip:
  - Iris spans ~50% of eye width and ~92% of eye height with upper lid overlapping top ~14%
    of the iris -> calm, soulful, focused gaze (zero startled/wide-eyed look!)
  - Deep velvety chestnut (female) & espresso (male) iris with crisp dark limbal ring,
    subtle radial fibers, warm luminous lower-iris crescent, deep centered pupil, and
    crisp jewel-like dual studio catchlights (10:30 primary + 4:30 soft fill)
  - Soft natural ivory sclera with realistic upper-lid cast shadow (never glowing white)
  - Defined, naturally tapered dark upper eyelash line framing both eyes identically
  - Matching 60x60 convex cornea normal map + glossy cornea metallicRoughness (roughness ~0.08)
"""
import json
import math
import sys
from PIL import Image, ImageDraw, ImageFilter


def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else (hi if v > hi else v)


def smoothstep(e0, e1, x):
    t = clamp((x - e0) / max(1e-6, e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def paint_hd_eye_blocks(base_img, norm_img, mr_img, spec):
    iris_rgb = spec["irisColor"]
    iris_inner_rgb = spec["irisInner"]
    lash_rgb = spec["lashColor"]
    skin_rgb = spec["skinColor"]
    is_female = spec.get("gender", "male") == "female"
    has_glasses_tint = spec.get("glassesTint", False)
    aspect = spec.get("eyeAspect", 2.0)

    # Golden-ratio soulful iris proportions (eyeH = 1.0, eyeW = aspect ~2.0):
    # Larger iris (0.52 female / 0.50 male) positioned slightly higher (iris_cy = -0.06)
    # so the top ~24-27% of the iris is naturally tucked under the curved upper eyelash
    # and upper-lid cast shadow (zero white sclera visible above the iris!).
    iris_r = spec.get("irisRadius", 0.55 if is_female else 0.53)
    pupil_r = iris_r * 0.44
    iris_cy = spec.get("irisCy", -0.075 if is_female else -0.07)

    b_px = base_img.load()
    x0, y0, size = 900, 4, 120

    for py in range(y0 - 4, y0 + size + 4):
        for px in range(x0 - 4, x0 + size + 4):
            u = ((px - x0 + 0.5) / size - 0.5) * 2.0  # [-1, 1] left-to-right
            v = ((py - y0 + 0.5) / size - 0.5) * 2.0  # [-1, 1] top-to-bottom

            almond_h = math.pow(max(0.06, 1.0 - min(0.99, u * u)), 0.56)
            ix = u * aspect * 0.5
            iy = v * 0.5 * almond_h - iris_cy
            r = math.hypot(ix, iy)
            ang = math.atan2(iy, ix)

            # Warm natural off-white sclera (never harsh glowing white) with corner warmth & AO
            corner_pink = smoothstep(0.48, 0.96, abs(u))
            sc_r = lerp(218.0, 192.0, corner_pink * 0.58)
            sc_g = lerp(212.0, 164.0, corner_pink * 0.58)
            sc_b = lerp(207.0, 158.0, corner_pink * 0.58)

            # Inner/outer corner + subtle lower-rim ambient occlusion on the sclera
            corner_ao = 1.0 - 0.25 * clamp(u * u * 0.92, 0.0, 1.0)
            lower_ao = 1.0 - 0.12 * smoothstep(0.32, 0.80, v)
            sc_ao = corner_ao * lower_ao
            col_r, col_g, col_b = sc_r * sc_ao, sc_g * sc_ao, sc_b * sc_ao

            # Iris + Crisp Dark Limbal Ring + Radial Fibers + Warm Lower Crescent + Deep Pupil
            if r < iris_r + 0.045:
                iris_mask = 1.0 - smoothstep(iris_r - 0.020, iris_r + 0.024, r)
                limbal_t = smoothstep(iris_r * 0.70, iris_r * 0.98, r)

                fiber = (
                    0.5
                    + 0.24 * math.sin(ang * 22.0 + 0.4)
                    + 0.14 * math.cos(ang * 38.0 - 0.7)
                    + 0.08 * math.sin(ang * 60.0)
                )
                # Warm lower-iris luminous crescent (signature of lively, expressive eyes)
                lower_glow = smoothstep(0.02, iris_r * 0.82, iy) * (1.0 - limbal_t * 0.55)

                radial_t = clamp((r - pupil_r) / max(1e-4, iris_r - pupil_r), 0.0, 1.0)
                ir_r = lerp(iris_inner_rgb[0], iris_rgb[0], radial_t * 0.72)
                ir_g = lerp(iris_inner_rgb[1], iris_rgb[1], radial_t * 0.72)
                ir_b = lerp(iris_inner_rgb[2], iris_rgb[2], radial_t * 0.72)

                mod = 0.88 + 0.22 * fiber + 0.42 * lower_glow
                ir_r = clamp(ir_r * mod, 0, 255)
                ir_g = clamp(ir_g * mod, 0, 255)
                ir_b = clamp(ir_b * mod, 0, 255)

                # Rich dark limbal ring framing iris cleanly against sclera
                limb_mult = 1.0 - 0.52 * limbal_t
                ir_r *= limb_mult
                ir_g *= limb_mult
                ir_b *= limb_mult

                # Deep centered pupil
                pupil_t = 1.0 - smoothstep(pupil_r - 0.018, pupil_r + 0.018, r)
                ir_r = lerp(ir_r, 14.0, pupil_t)
                ir_g = lerp(ir_g, 11.0, pupil_t)
                ir_b = lerp(ir_b, 16.0, pupil_t)

                col_r = lerp(col_r, ir_r, iris_mask)
                col_g = lerp(col_g, ir_g, iris_mask)
                col_b = lerp(col_b, ir_b, iris_mask)

            # Soft upper-eyelid cast shadow over top 25-30% of visible sclera + iris
            lash_bottom = (-0.56 if is_female else -0.62) - 0.14 * (u * u)
            top_shadow = 1.0 - smoothstep(lash_bottom - 0.06, 0.08, v)
            sh_strength = 0.42 if is_female else 0.44
            sh_mult = 1.0 - sh_strength * (top_shadow ** 1.15)
            col_r *= sh_mult
            col_g *= sh_mult * 0.99
            col_b *= sh_mult * 1.02

            # Crisp Jewel-like Dual Specular Catchlights (10:30 primary key + 4:30 soft secondary)
            # Attenuate catchlights cleanly where the upper eyelash overlaps
            lid_clear = smoothstep(lash_bottom - 0.04, lash_bottom + 0.10, v)
            d_key = math.hypot(ix + iris_r * 0.28, iy + iris_r * 0.18)
            key_glint = (1.0 - smoothstep(0.040, 0.082, d_key)) * lid_clear
            d_fill = math.hypot(ix - iris_r * 0.32, iy - iris_r * 0.28)
            fill_glint = (1.0 - smoothstep(0.022, 0.052, d_fill)) * 0.54 * lid_clear

            glint = clamp(key_glint * 0.94 + fill_glint, 0.0, 0.96)
            col_r = lerp(col_r, 255.0, glint)
            col_g = lerp(col_g, 254.0, glint)
            col_b = lerp(col_b, 252.0, glint)

            if has_glasses_tint:
                col_r = lerp(col_r, 228.0, 0.05)
                col_g = lerp(col_g, 234.0, 0.05)
                col_b = lerp(col_b, 242.0, 0.07)

            # Natural curved tapered upper eyelash line (graceful arch for female; clean subtle rim for male)
            lash_top = -0.86
            lash_body = (1.0 - smoothstep(lash_bottom - 0.09, lash_bottom + 0.05, v)) * smoothstep(
                lash_top - 0.06, lash_top + 0.06, v
            )
            lash_strength = (0.95 if is_female else 0.84) * (1.0 - 0.18 * (u * u))
            col_r = lerp(col_r, lash_rgb[0], lash_body * lash_strength)
            col_g = lerp(col_g, lash_rgb[1], lash_body * lash_strength)
            col_b = lerp(col_b, lash_rgb[2], lash_body * lash_strength)

            # Soft skin-toned upper eyelid crease above the lash line so eyes blend organically into the face
            upper_skin_t = 1.0 - smoothstep(-0.98, lash_top + 0.02, v)
            crease_shade = 0.74 if is_female else 0.76
            col_r = lerp(col_r, skin_rgb[0] * crease_shade, upper_skin_t * 0.92)
            col_g = lerp(col_g, skin_rgb[1] * (crease_shade - 0.04), upper_skin_t * 0.92)
            col_b = lerp(col_b, skin_rgb[2] * (crease_shade - 0.06), upper_skin_t * 0.92)

            # Soft warm lower-lid rim & subtle orbital shadow blending seamlessly into lower socket skin
            bot_t = smoothstep(0.68, 0.96, v)
            col_r = lerp(col_r, skin_rgb[0] * 0.79, bot_t * 0.88)
            col_g = lerp(col_g, skin_rgb[1] * 0.74, bot_t * 0.88)
            col_b = lerp(col_b, skin_rgb[2] * 0.71, bot_t * 0.88)

            # Soft inner/outer corner orbital skin blend so corners never look sharp or pasted-on
            corner_blend = smoothstep(0.86, 1.0, abs(u))
            col_r = lerp(col_r, skin_rgb[0] * 0.80, corner_blend * 0.65)
            col_g = lerp(col_g, skin_rgb[1] * 0.75, corner_blend * 0.65)
            col_b = lerp(col_b, skin_rgb[2] * 0.72, corner_blend * 0.65)

            if 0 <= px < base_img.width and 0 <= py < base_img.height:
                b_px[px, py] = (
                    int(clamp(col_r, 0, 255)),
                    int(clamp(col_g, 0, 255)),
                    int(clamp(col_b, 0, 255)),
                )

    # Matching 60x60 Convex Cornea Normal Map + Glossy Cornea Roughness [450..510, 2..62]
    n_px = norm_img.load()
    m_px = mr_img.load()
    nx0, ny0, nsize = 450, 2, 60
    for py in range(ny0 - 2, ny0 + nsize + 2):
        for px in range(nx0 - 2, nx0 + nsize + 2):
            u = ((px - nx0 + 0.5) / nsize - 0.5) * 2.0
            v = ((py - ny0 + 0.5) / nsize - 0.5) * 2.0
            in_cornea = smoothstep(-0.62, -0.40, v) * (1.0 - smoothstep(0.58, 0.80, v)) * (
                1.0 - smoothstep(0.75, 0.96, abs(u))
            )
            nx = clamp(u * 0.28 * in_cornea, -0.5, 0.5)
            ny = clamp(-v * 0.28 * in_cornea, -0.5, 0.5)
            nz = math.sqrt(max(0.05, 1.0 - nx * nx - ny * ny))
            if 0 <= px < norm_img.width and 0 <= py < norm_img.height:
                n_px[px, py] = (
                    int(clamp((nx * 0.5 + 0.5) * 255.0, 0, 255)),
                    int(clamp((ny * 0.5 + 0.5) * 255.0, 0, 255)),
                    int(clamp((nz * 0.5 + 0.5) * 255.0, 0, 255)),
                )
            rough_g = int(lerp(208.0, 22.0, in_cornea))
            metal_b = int(lerp(0.0, 10.0, in_cornea))
            if 0 <= px < mr_img.width and 0 <= py < mr_img.height:
                m_px[px, py] = (255, rough_g, metal_b)


def clean_eye_sockets_on_body(base_img, norm_img, mr_img, face_mask_tris, spec):
    if not face_mask_tris:
        return

    skin_rgb = tuple(int(c) for c in spec["skinColor"])
    w, h = base_img.size

    mask = Image.new("L", (w, h), 0)
    mdraw = ImageDraw.Draw(mask)
    for tri in face_mask_tris:
        pts = [(tri[0] * w, tri[1] * h), (tri[2] * w, tri[3] * h), (tri[4] * w, tri[5] * h)]
        alpha = int(clamp(tri[6], 0.0, 1.0) * 255)
        mdraw.polygon(pts, fill=alpha)

    # Tighter feather radius (1.8px instead of 3.0px) so the mask never bleeds up into eyebrows
    mask = mask.filter(ImageFilter.GaussianBlur(radius=1.8))
    # Warmer, naturally shaded orbital eyelid tone (eliminates pale cheek-skin halos around sockets)
    socket_fill = Image.new(
        "RGB",
        (w, h),
        (
            int(clamp(skin_rgb[0] * 0.87, 0, 255)),
            int(clamp(skin_rgb[1] * 0.82, 0, 255)),
            int(clamp(skin_rgb[2] * 0.79, 0, 255)),
        ),
    )
    blended = Image.composite(socket_fill, base_img, mask)
    base_img.paste(blended)

    nw, nh = norm_img.size
    nmask = mask.resize((nw, nh), Image.Resampling.BILINEAR)
    flat_norm = Image.new("RGB", (nw, nh), (128, 128, 255))
    norm_img.paste(Image.composite(flat_norm, norm_img, nmask))

    matte_mr = Image.new("RGB", (nw, nh), (255, 192, 0))
    mr_img.paste(Image.composite(matte_mr, mr_img, nmask))


def process(job_json_path):
    with open(job_json_path, "r", encoding="utf-8") as f:
        job = json.load(f)

    base_in = Image.open(job["baseIn"]).convert("RGB")
    norm_in = Image.open(job["normIn"]).convert("RGB")
    mr_in = Image.open(job["mrIn"]).convert("RGB")

    BODY_W = 890
    base_out = Image.new("RGB", (1024, 1024), tuple(int(c) for c in job["spec"]["skinColor"]))
    base_resized = base_in.resize((BODY_W, 1024), Image.Resampling.LANCZOS)
    base_out.paste(base_resized, (0, 0))
    edge_col = base_resized.crop((BODY_W - 1, 0, BODY_W, 1024))
    for dx in range(6):
        base_out.paste(edge_col, (BODY_W + dx, 0))

    N_BODY_W = 445
    norm_out = Image.new("RGB", (512, 512), (128, 128, 255))
    norm_resized = norm_in.resize((N_BODY_W, 512), Image.Resampling.LANCZOS)
    norm_out.paste(norm_resized, (0, 0))
    n_edge = norm_resized.crop((N_BODY_W - 1, 0, N_BODY_W, 512))
    for dx in range(4):
        norm_out.paste(n_edge, (N_BODY_W + dx, 0))

    mr_out = Image.new("RGB", (512, 512), (255, 195, 0))
    mr_resized = mr_in.resize((N_BODY_W, 512), Image.Resampling.LANCZOS)
    mr_out.paste(mr_resized, (0, 0))
    m_edge = mr_resized.crop((N_BODY_W - 1, 0, N_BODY_W, 512))
    for dx in range(4):
        mr_out.paste(m_edge, (N_BODY_W + dx, 0))

    clean_eye_sockets_on_body(base_out, norm_out, mr_out, job.get("socketTris", []), job["spec"])
    paint_hd_eye_blocks(base_out, norm_out, mr_out, job["spec"])

    base_out.save(job["baseOut"], "WEBP", quality=88, method=6)
    norm_out.save(job["normOut"], "WEBP", quality=90, method=6)
    mr_out.save(job["mrOut"], "WEBP", quality=88, method=6)


if __name__ == "__main__":
    process(sys.argv[1])
