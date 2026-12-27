
"use client";

import { useEffect, useRef } from "react";

declare global {
  interface Window {
    adsbygoogle: unknown[];
  }
}

interface AdSenseAdProps {
  slot: string;
  format?: "responsive" | "square";
}

export default function AdSenseAd({
  slot,
  format = "responsive",
}: AdSenseAdProps) {
  const adRef = useRef<HTMLModElement>(null);
  const pushed = useRef(false);

  useEffect(() => {
    if (pushed.current || !adRef.current) return;

    pushed.current = true;

    try {
      window.adsbygoogle = window.adsbygoogle || [];
      window.adsbygoogle.push({});
    } catch (error) {
      console.error("AdSense error:", error);
    }
  }, []);

  const publisherId = process.env.NEXT_PUBLIC_ADSENSE_ID;

  if (!publisherId) return null;

  const isSquare = format === "square";

  return (
    <ins
      ref={adRef}
      className="adsbygoogle"
      style={
        isSquare
          ? {
              display: "inline-block",
              width: "300px",
              height: "250px",
            }
          : { display: "block" }
      }
      data-ad-client={publisherId}
      data-ad-slot={slot}
      {...(!isSquare && {
        "data-ad-format": "auto",
        "data-full-width-responsive": "true",
      })}
    />
  );
}
