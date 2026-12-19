import { html, render } from "lit-html";
import { sharedStylesLink } from "../styles/shared-styles.ts";
// via src/: the catalog test recognises the import by its "core/i18n/i18n" path
import { t } from "../../core/i18n/i18n.ts";
import { dialogFrameClass } from "./dialog-frame.ts";

const DIALOG_ID = "ft-confirm-dialog";

interface ConfirmDialogOptions {
  /** The heading, and the dialog's name: "Restore cloud settings" when left out. */
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Confirming is the risky answer: it gets the red button, cancelling a plain one. */
  danger?: boolean;
}

/** True when confirmed; cancelling and closing the dialog are both a no. */
export async function showConfirmDialog(options: ConfirmDialogOptions): Promise<boolean> {
  return (await askDialog(options)) === true;
}

/** For two answers that both do something: null when closed without one. */
export async function askDialog(options: ConfirmDialogOptions): Promise<boolean | null> {
  const {
    title = t("Restore cloud settings"),
    message,
    confirmLabel = t("Confirm"),
    cancelLabel = t("Cancel"),
    danger,
  } = options;

  document.getElementById(DIALOG_ID)?.remove();

  const dialog = document.createElement("dialog");
  dialog.id = DIALOG_ID;
  dialog.setAttribute("aria-label", title);
  dialog.className = dialogFrameClass();
  dialog.style.padding = "0";
  dialog.style.border = "none";
  dialog.style.borderRadius = "1rem";
  dialog.style.maxWidth = "26rem";
  dialog.style.width = "calc(100dvw - 2rem)";

  const host = document.createElement("div");
  const shadow = host.attachShadow({ mode: "open" });

  let resolvePromise!: (value: boolean | null) => void;
  const promise = new Promise<boolean | null>((r) => (resolvePromise = r));

  let settled = false;
  const resolve = (value: boolean | null) => {
    if (settled) return;
    settled = true;
    dialog.close();
    dialog.remove();
    resolvePromise(value);
  };

  render(
    html`
      <!-- Shared sheet as a <link>: the file is already in the HTTP cache and
           the engine shares the parsed copy, instead of inlining ~300 KB of
           CSS text into this root every time the dialog opens. -->
      ${sharedStylesLink()}
      <div
        data-theme="light"
        class="alert items-center shadow-2xl"
        style="border-radius:1rem;"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
          class="h-6 w-6 shrink-0 stroke-current"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
        <div class="flex flex-col gap-1 text-left">
          <h3 class="font-bold text-base">${title}</h3>
          <p class="text-sm opacity-80">${message}</p>
        </div>
        <div class="flex gap-2 mt-2">
          <button
            class="btn btn-sm ${danger ? "btn-ghost" : "btn-error"}"
            @click="${() => resolve(false)}"
          >
            ${cancelLabel}
          </button>
          <button
            class="btn btn-sm ${danger ? "btn-error" : "btn-success"} font-bold"
            @click="${() => resolve(true)}"
          >
            ${confirmLabel}
          </button>
        </div>
      </div>
    `,
    shadow,
  );

  dialog.appendChild(host);
  document.body.appendChild(dialog);
  dialog.showModal();

  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) resolve(null);
  });
  // Escape closes a modal dialog by itself: without an answer the caller
  // waited for ever and the closed dialog stayed in the page.
  dialog.addEventListener("close", () => resolve(null));

  return promise;
}
