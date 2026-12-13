import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { type Entity, type Business, money, date } from "./core";
export function download(r: Entity, b: Business, status: string) {
  const doc = new jsPDF();
  doc
    .setTextColor("#202227")
    .setFontSize(22)
    .text("Invoice", 15, 22)
    .text(r.name, 195, 22, { align: "right", maxWidth: 125 });
  doc
    .setFontSize(10)
    .text(
      status +
        "    /    Issued " +
        date(r.issue) +
        "    /    Due " +
        date(r.due),
      15,
      34,
    );
  autoTable(doc, {
    startY: 43,
    theme: "plain",
    head: [["FROM", "BILL TO"]],
    body: [[b, r.client].map((x) => [x.name, x.address, x.email].join("\n"))],
    styles: { cellWidth: 90 },
  });
  autoTable(doc, {
    head: [["Services", "Qty", "Unit price", "Amount"]],
    body: r.items.map((l) => [
      l.description,
      l.quantity,
      money(l.price),
      money(l.quantity * l.price),
    ]),
    headStyles: { fillColor: "#4349a3" },
    columnStyles: { 0: { cellWidth: 85 } },
  });
  autoTable(doc, {
    theme: "plain",
    margin: { left: 95 },
    body: [
      ["Subtotal", money(r.subtotal)],
      ["Discount", money(r.discount)],
      ["Tax", r.tax + "%"],
      ["Total", money(r.total)],
      ["Payments", money(r.paid)],
      ["Balance", money(status === "Void" ? 0 : r.total - r.paid)],
    ],
  });
  if (r.notes) autoTable(doc, { theme: "plain", body: [[r.notes]] });
  doc.save(r.name + ".pdf");
}
