// A guilloche built from rotated ellipses, as on the diagnostic stamp.
const seal = document.querySelector(".seal");
for (const [count, offset, rx, ry] of [
  [90, 172, 298, 205],
  [90, 147, 291, 179],
]) {
  for (let i = 0; i < count; i++) {
    const line = document.createElementNS(seal.namespaceURI, "ellipse");
    line.setAttribute("rx", rx);
    line.setAttribute("ry", ry);
    line.setAttribute("cx", offset);
    line.setAttribute("transform", "rotate(" + (360 * i) / count + ")");
    seal.append(line);
  }
}

const picker = document.querySelector("#picker");
const address = document.querySelector("#address");
const notice = document.querySelector("#notice");
function showAddress() {
  const selected = picker.querySelector(":checked").value;
  address.value =
    { edge: "edge", chrome: "chrome", gost: "chrome", yandex: "browser" }[
      selected
    ] + "://extensions";
  document.querySelector("#yandex").hidden = selected !== "yandex";
  notice.textContent = "";
}
picker.addEventListener("change", showAddress);
window.addEventListener("pageshow", showAddress);
address.addEventListener("click", () => address.select());
document.querySelector("#copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(address.value);
    notice.textContent = "Адрес скопирован";
  } catch {
    address.focus();
    address.select();
    notice.textContent = "Скопируйте выделенный адрес вручную.";
  }
});
picker.hidden = false;
document.querySelector("#fallback").hidden = true;
