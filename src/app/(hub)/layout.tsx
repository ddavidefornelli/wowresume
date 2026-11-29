import { Suspense } from "react";
import { Account, AccountFallback } from "./account";
import { HubNav } from "./hub-nav";

/**
 * The signed-in app: a slim rail on the left (a bar along the bottom on phones) around
 * Home, Resume and Jobs. The shell is static; only the account slot reads the session.
 */
export default function HubLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-svh flex-1 flex-col bg-[#000000] text-[#ededed] print:block print:min-h-0 print:bg-white">
      <HubNav
        account={
          <Suspense fallback={<AccountFallback />}>
            <Account />
          </Suspense>
        }
      />
      <div className="flex min-w-0 flex-1 flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0 md:pl-[72px] print:p-0">
        {children}
      </div>
    </div>
  );
}
