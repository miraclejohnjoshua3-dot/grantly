/** Shared give flow: opens the sheet, then the success moment. */
import { useCallback, useState } from "react";
import type { GiftResult } from "../lib/api";
import type { Post } from "../lib/types";
import { GiveSheet } from "./GiveSheet";
import { GiveSuccess } from "./GiveSuccess";
import { ReportSheet } from "./ReportSheet";
import { Toast } from "./Bits";

export function useGiveFlow() {
  const [giving, setGiving] = useState<Post | null>(null);
  const [success, setSuccess] = useState<{ r: GiftResult; post: Post } | null>(null);
  const [reporting, setReporting] = useState<Post | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const clearToast = useCallback(() => setToast(null), []);

  const ui = (
    <>
      {giving && (
        <GiveSheet
          post={giving}
          onClose={() => setGiving(null)}
          onSuccess={(r, post) => {
            setGiving(null);
            setSuccess({ r, post });
          }}
        />
      )}
      {success && <GiveSuccess result={success.r} post={success.post} onDone={() => setSuccess(null)} />}
      {reporting && (
        <ReportSheet
          post={reporting}
          onClose={() => setReporting(null)}
          onDone={() => {
            setReporting(null);
            setToast("Thank you. Our moderators will take a look.");
          }}
        />
      )}
      <Toast message={toast} onDone={clearToast} />
    </>
  );
  return { openGive: setGiving, openReport: setReporting, ui };
}
