"use client";
import { useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { LoaderCircle, TriangleAlert, X } from "lucide-react";
import { reconcileOrderBooks } from "@/lib/accounting/actions";
import { formatMoney } from "@/lib/money";

/**
 * The explicit repair for deliveries that never reached the ledger. The
 * warning stays on the books page until the gap is gone; the dialog exists so a
 * phone tap cannot post money by accident.
 */
export function ReconcileOrders({
  orders,
  total,
  from,
  to,
}: {
  orders: number;
  total: number;
  from: string;
  to: string;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, start] = useTransition();

  function repair() {
    dialog.current?.close();
    start(async () => {
      const result = await reconcileOrderBooks();
      if (result.ok) {
        toast.success(result.message);
        router.push(`/admin/books?from=${from}&to=${to}`);
        router.refresh();
      } else {
        toast.error(result.message);
      }
    });
  }

  return (
    <div className="admin-callout" data-tone="bad">
      <h2 className="admin-strong">
        {orders} delivered {orders === 1 ? "order" : "orders"} worth {formatMoney(total)} after go-live are not in the
        books.
      </h2>
      <p>
        This usually means they were delivered before the books started or while accounting was off. Their sales, costs
        and returns will keep missing until you repair them.
      </p>
      <div className="admin-inline">
        <button type="button" className="admin-btn danger" disabled={pending} onClick={() => dialog.current?.showModal()}>
          {pending && <LoaderCircle size={15} className="admin-spin" />} Post missing sales
        </button>
      </div>

      <dialog ref={dialog} className="admin-dialog sm">
        <div className="admin-dialog-head">
          <span className="admin-icon-tile" data-tone="bad">
            <TriangleAlert size={18} />
          </span>
          <div>
            <h2>Post missing sales?</h2>
            <p>
              {orders === 1 ? "One delivered order" : `${orders} delivered orders`} will be added to the ledger using
              the date each was delivered. Existing rows are left alone and a second run does nothing.
            </p>
          </div>
          <button
            type="button"
            className="admin-btn icon ghost"
            onClick={() => dialog.current?.close()}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        <div className="admin-dialog-foot">
          <button type="button" className="admin-btn" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="button" className="admin-btn danger" disabled={pending} onClick={repair}>
            {pending && <LoaderCircle size={15} className="admin-spin" />} Post {orders === 1 ? "sale" : "sales"}
          </button>
        </div>
      </dialog>
    </div>
  );
}
