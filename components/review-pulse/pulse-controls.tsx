"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import s from "@/components/review-pulse/review-pulse.module.css";

/** Jump to another ORM client's Review Pulse. */
export function ClientPicker({ clients, currentId }: { clients: Array<{ id: number; name: string }>; currentId: number }) {
  const router = useRouter();
  return (
    <label className={s.picker}>
      Practice
      <select id="review-pulse-client" value={currentId} onChange={(e) => router.push(`/review-pulse/${e.target.value}`)}>
        {clients.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}

const fileName = (name: string) =>
  `${name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "practice"}-review-qr`;

/** Copy the review link, or download the QR code as PNG or as SVG for print. */
export function QrActions({ link, svg, name }: { link: string; svg: string; name: string }) {
  const [status, setStatus] = useState("");
  const flash = (text: string) => {
    setStatus(text);
    setTimeout(() => setStatus(""), 2500);
  };

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      flash("Link copied");
    } catch {
      flash("Copy failed; select the link above");
    }
  }

  async function download(kind: "png" | "svg") {
    try {
      const href =
        kind === "png"
          ? await QRCode.toDataURL(link, { width: 1200, margin: 2, errorCorrectionLevel: "M", color: { dark: "#264F91", light: "#ffffff" } })
          : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      const a = document.createElement("a");
      a.href = href;
      a.download = `${fileName(name)}.${kind}`;
      a.click();
    } catch {
      flash("Could not make the QR file");
    }
  }

  return (
    <>
      <div className={s.qrButtons}>
        <button type="button" onClick={() => void copy()}>
          Copy link
        </button>
        <button type="button" onClick={() => void download("png")}>
          PNG
        </button>
        <button type="button" onClick={() => void download("svg")}>
          SVG for print
        </button>
      </div>
      <div className={s.status} role="status">
        {status}
      </div>
    </>
  );
}

/** Copy a suggested reply. */
export function CopyReply({ text }: { text: string }) {
  const [label, setLabel] = useState("Copy reply");
  return (
    <button
      type="button"
      className={s.pill}
      onClick={() => {
        navigator.clipboard
          .writeText(text)
          .then(() => setLabel("Copied"))
          .catch(() => setLabel("Copy failed; select the text"))
          .finally(() => setTimeout(() => setLabel("Copy reply"), 2500));
      }}
    >
      {label}
    </button>
  );
}
