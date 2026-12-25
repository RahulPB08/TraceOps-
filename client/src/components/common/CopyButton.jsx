import { useState } from "react";
import { Copy, Check } from "lucide-react";
import { Button } from "./Button.jsx";

export function CopyButton({ text, label = "Copy", size = "sm", variant = "secondary" }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable in non-HTTPS contexts.
    }
  };

  return (
    <Button variant={variant} size={size} onClick={handleCopy}>
      {copied ? (
        <Check className="w-3.5 h-3.5 text-emerald-600" />
      ) : (
        <Copy className="w-3.5 h-3.5" />
      )}
      {copied ? "Copied" : label}
    </Button>
  );
}
