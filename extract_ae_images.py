import pymupdf
from PIL import Image
import io
import os

pdf_path = 'BẢNG GIÁ AE 09.2026.pdf'
out_dir = 'images/products'
os.makedirs(out_dir, exist_ok=True)

# Image mapping based on page and xref
# Page 1:
# - xref 4: AE1500-LR (Sạc 1.5A)
# - xref 5: AE1500PIN (Pin 1.5A)
# - xref 6: AE3000PIN (Pin 3.0A)
# - xref 7: AE4500PIN (Pin 4.5A)
# Page 2:
# - xref 9: AE6010-LR (Thân máy khoan 55Nm)
# - xref 10: AE10013-LR (Thân máy khoan pin 90Nm)
# - xref 11: AE35012-LR (Thân bulon 350Nm)
# - xref 12: AG6010G5 (Bộ khoan pin 21V - pin 5 cells)
# - xref 13: AG6010G10 (Bộ khoan pin 21V - pin 10 cells)
# Page 3:
# - xref 15: AE10013G10 (Bộ khoan pin 21V - 90Nm)
# - xref 16: AE35012G10 (Bộ bulon 380Nm)

image_mapping = {
    4: "ae-sac-pin-1-5a-ae1500-lr.png",
    5: "ae-pin-1-5a-ae1500pin.png",
    6: "ae-pin-3-0a-ae3000pin.png",
    7: "ae-pin-4-5a-ae4500pin.png",
    9: "ae-than-may-khoan-55nm-ae6010-lr.png",
    10: "ae-than-may-khoan-90nm-ae10013-lr.png",
    11: "ae-than-bulon-350nm-ae35012-lr.png",
    12: "ae-bo-khoan-pin-21v-55nm-ag6010g5.png",
    13: "ae-bo-khoan-pin-21v-55nm-ag6010g10.png",
    15: "ae-bo-khoan-pin-21v-90nm-ae10013g10.png",
    16: "ae-bo-bulon-380nm-ae35012g10.png"
}

doc = pymupdf.open(pdf_path)

for xref, filename in image_mapping.items():
    base_img = doc.extract_image(xref)
    img_bytes = base_img["image"]
    img = Image.open(io.BytesIO(img_bytes))
    target_path = os.path.join(out_dir, filename)
    img.save(target_path, format="PNG")
    print(f"Extracted xref {xref} -> {target_path} ({img.size[0]}x{img.size[1]})")

print("All 11 product images successfully extracted!")
