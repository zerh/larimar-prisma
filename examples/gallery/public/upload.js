// Shows the selected photo before it is uploaded, and rejects large files without sending them.
const LIMIT = 8 * 1024 * 1024;
const form = document.getElementById("upload");
const input = form.querySelector("input[type=file]");
const preview = document.getElementById("preview");
const problem = document.getElementById("problem");

input.addEventListener("change", () => {
  const file = input.files[0];
  const tooLarge = file && file.size > LIMIT;
  problem.textContent = tooLarge ? "The photo is larger than 8 MB." : "";
  if (tooLarge) input.value = "";
  if (preview.src) URL.revokeObjectURL(preview.src);
  preview.hidden = !file || tooLarge;
  if (!preview.hidden) preview.src = URL.createObjectURL(file);
});
