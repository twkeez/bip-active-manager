"use client";

import Link from "next/link";
import { useState } from "react";
import p from "@/components/review-pulse/print.module.css";

const ASK = "Loved your visit? Leave us a Google review";
const HOW = "Point your phone's camera at the code, then tap the link.";

/** The sheets plus their toolbar. The printed name can be edited before printing; nothing is saved. */
export function PrintSheets({ layout, defaultName, qrSvg, backHref }: { layout: "cards" | "tent"; defaultName: string; qrSvg: string; backHref: string }) {
  const [name, setName] = useState(defaultName);
  const qrBox = <div className={p.qr} dangerouslySetInnerHTML={{ __html: qrSvg }} />;
  return (
    <>
      <div className={p.toolbar}>
        <Link href={backHref}>← Review Pulse</Link>
        <Link href="?layout=cards" className={layout === "cards" ? p.on : undefined}>
          4 cards per sheet
        </Link>
        <Link href="?layout=tent" className={layout === "tent" ? p.on : undefined}>
          Table tent
        </Link>
        <button type="button" className={p.print} onClick={() => window.print()}>
          Print
        </button>
        <label className={p.nameField}>
          Name to print
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </label>
        <p className={p.hint}>
          {layout === "cards"
            ? "Print on letter paper or card stock at 100% scale (not “fit to page”), then cut on the dashed lines. Each card is 4¼ × 5½ inches."
            : "Print on letter card stock at 100% scale (not “fit to page”), fold on the dashed line, and stand it up. Both sides read the right way up."}{" "}
          Scan one with a phone before printing a stack. A name changed here is not saved.
        </p>
      </div>

      {layout === "cards" ? (
        <div className={`${p.sheet} ${p.cards}`}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={p.card}>
              <div className={p.practice}>{name}</div>
              <div className={p.stars}>★★★★★</div>
              <div className={p.ask}>{ASK}</div>
              {qrBox}
              <div className={p.rule} />
              <div className={p.how}>{HOW}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className={`${p.sheet} ${p.tent}`}>
          {[true, false].map((flipped) => (
            <div key={String(flipped)} className={`${p.panel} ${flipped ? p.flip : ""}`}>
              <div>
                <p className={p.practice}>{name}</p>
                <div className={p.rule} />
                <p className={p.ask}>{ASK}</p>
                <p className={p.how}>
                  <span className={p.stars}>★★★★★</span>
                  <br />
                  {HOW}
                </p>
              </div>
              {qrBox}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
