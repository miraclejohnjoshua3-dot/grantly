/** The Grantly mark, inlined from the single source file src/brand/grantly-mark.svg. */
import { useId } from "react";
import markSvg from "../brand/grantly-mark.svg?raw";
import { APP_NAME } from "../config";

function uniquify(svg: string, suffix: string): string {
  // Gradient ids must be unique per inline copy or a hidden copy can break the visible one.
  return svg.replaceAll("grantlyG", `grantlyG${suffix}`);
}

export function LogoMark({ size = 32, plain = false, className = "" }: { size?: number; plain?: boolean; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  let svg = uniquify(markSvg, id);
  if (plain) svg = svg.replace(/<rect class="mark-bg"[^>]*\/>/, "");
  return (
    <span
      className={className}
      style={{ width: size, height: size, display: "inline-block", lineHeight: 0 }}
      // Trusted, bundled asset (not user input).
      dangerouslySetInnerHTML={{ __html: svg.replace("<svg ", '<svg width="100%" height="100%" ') }}
    />
  );
}

export function Wordmark({ size = 30 }: { size?: number }) {
  return (
    <span className="wordmark">
      <LogoMark size={size} />
      <span>{APP_NAME}</span>
    </span>
  );
}

export { markSvg };
