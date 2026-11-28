<<<<<<< HEAD
# CodePrint

Turn screenshots of your source code and program output into a single A4 portrait PDF.
Everything runs in your browser. Images are never uploaded anywhere.

Made by Harsh Vadgave · VadVerse

## How to use

1. Add 1–3 source code screenshots and exactly 1 program output screenshot (PNG, JPG or WebP).
2. A crop editor opens for each new screenshot. Review the proposed crop, then click **Apply Crop**.
3. Optionally set the experiment number and title, page margin and spacing.
4. Check the A4 preview, then click **Download PDF**. The file downloads as `CodePrint_Experiment.pdf`.

You can reorder code screenshots, replace or remove any image, reopen the crop editor with **Crop**, and use **Reset all** to start over. **Print preview** prints only the A4 page.

## Smart Auto-Crop

- **Auto Crop:** finds text regions in a downscaled copy of the image, ignores flat panels, gradients and shadows, and adds a safety margin (default 2%, adjustable).
- **Manual Crop:** drag the box or its 8 handles, with zoom.
- **Keep Original:** uses the full screenshot.
- The original image is never modified, so you can reset or change the crop at any time.
- When detection is unsure, it keeps more of the image or the whole image, and suggests Manual Crop.

## Layout rules

- Code screenshots sit in one row at the top-left: 1, 2 or 3 across.
- Code size depends only on the number of code screenshots, their aspect ratios, the printable width and a fixed height cap (60% of the printable height). The output never changes it.
- The output sits one spacing gap below the code, scaled to fit the printable width and the remaining height, with its aspect ratio kept. If it is limited by height, its bottom edge lands on the bottom margin.
- All images keep their aspect ratio and are never cropped or stretched by the layout.
- A warning appears if text would print at less than about 45% of its on-screen size, or if there is no room left for the output.
- The preview and the PDF use the same layout function (`computeLayout` in `script.js`).

## Project structure

```
CodePrint/
├── index.html
├── style.css
├── script.js
├── README.md
└── .gitignore
```

## Tech

HTML5, CSS3, vanilla JavaScript (ES6+), the Canvas API, and [jsPDF](https://github.com/parallax/jsPDF) via CDN.

## Limits

- Images over 12,000 px on a side or 30 MB are rejected.
- Images are capped at 4000 px on the long side when embedded in the PDF.
- Auto-crop is heuristic. Always check the box before applying, especially for screenshots with mixed backgrounds.
=======
# vadverse-codeprint
>>>>>>> f0078ffe175847f133dc305a1f15532bf84c83d4
