import Link from "next/link";
import { ResumeChecker } from "./resume-checker";

export default function Home() {
  return (
    <div className="relative flex flex-1 flex-col items-center overflow-hidden bg-black px-4 pb-20 text-[#ededed]">
      <div aria-hidden="true" className="dot-grid pointer-events-none absolute inset-x-0 top-0 h-[95svh] [mask-image:radial-gradient(ellipse_at_50%_40%,black_20%,transparent_70%)]" />
      <div className="relative flex w-full flex-col items-center">
        <header className="absolute inset-x-0 top-0 mx-auto flex h-16 w-full max-w-6xl items-center justify-between">
          <Link href="/" className="flex items-center gap-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.svg" alt="" width={28} height={28} />
            <span className="font-dot text-[22px] lowercase tracking-normal">wowresume</span>
          </Link>
          <nav className="flex items-center gap-1 font-mono text-[12px] uppercase tracking-[0.18em]">
            <Link href="/jobs" className="rounded-full px-3 py-1.5 text-[#8a8a8a] transition-colors hover:text-white">
              Jobs
            </Link>
            <Link
              href="/signin"
              className="rounded-full border border-[#2a2a2a] px-3.5 py-1.5 text-[#cfcfcf] transition-colors hover:border-white hover:text-white"
            >
              Sign in
            </Link>
          </nav>
        </header>

        {/* hero fills 95% of the screen so the next section peeks in below */}
        <div className="flex min-h-[95svh] w-full max-w-6xl flex-col items-center justify-center py-24">
          <h1 className="font-dot text-center text-[44px] leading-[0.95] sm:text-[60px] md:text-[80px] lg:text-[112px]">
            We do the work<Dot />
            <span className="block text-[#5c5c5c]">
              You get the job<Dot />
            </span>
          </h1>

          <p className="mt-8 max-w-xl text-center text-lg leading-snug tracking-[-0.01em] text-[#a3a3a3] sm:text-xl">
            We turn your projects and experience into a resume made for the
            exact job you want. You just hit apply.
          </p>

          <Link
            href="/welcome"
            className="group mt-10 flex h-14 items-center gap-3 rounded-full bg-white pl-7 pr-2 font-mono text-[15px] font-bold uppercase tracking-[0.14em] text-black transition-transform active:scale-[0.98] sm:h-16 sm:text-base"
          >
            Start for free
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black text-white transition-colors group-hover:bg-signal sm:h-12 sm:w-12">
              <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 transition-transform group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </span>
          </Link>
        </div>

        <ResumeChecker />

        <footer className="mt-24 flex w-full max-w-4xl items-center justify-between border-t border-[#1a1a1a] pt-6 font-mono text-[11px] uppercase tracking-[0.2em] text-[#555]">
          <span>© wowresume</span>
          <Link href="/privacy" className="hover:text-white">
            Privacy
          </Link>
        </footer>
      </div>
    </div>
  );
}

/** A round signal-red full stop; the dot font's own period is a cross. */
function Dot() {
  return <span aria-hidden="true" className="ml-[0.06em] inline-block h-[0.16em] w-[0.16em] rounded-full bg-signal align-baseline" />;
}
