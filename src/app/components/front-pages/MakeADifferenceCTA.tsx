import Link from "next/link";
import { Icon } from "@iconify/react";
import StartCampaignButton from "@/app/components/front-pages/StartCampaignButton";

export default function MakeADifferenceCTA() {
  return (
    <section className="container-1218 relative z-10 mt-24 flex flex-col items-center justify-between gap-16 py-16 lg:flex-row">
      <div className="flex w-full flex-col items-center justify-between gap-16 py-20 lg:flex-row">
        <div className="relative z-10 flex w-full flex-col items-start lg:w-1/2">
          <div className="flex items-center justify-center">
            <div className="mb-4 rounded-full border border-primary/30 bg-lightprimary px-5 py-2 text-xs font-bold uppercase tracking-[0.15em] text-primary dark:border-primary/35 dark:bg-primary/15 dark:text-primary">
              MAKE A DIFFERENCE TODAY
            </div>
          </div>

          <h2 className="mb-6 text-4xl font-black leading-[1.1] tracking-tight text-heading md:text-5xl lg:text-[2.5rem]">
            Start Your Campaign
            <br />
            <span className="text-primary dark:text-primary">
              and Make a Real Impact
            </span>
          </h2>

          <p className="mb-10 max-w-lg text-lg leading-relaxed text-muted-foreground">
            Whether you&apos;re supporting a family, a community project, or a
            life-changing initiative, HiilBox gives you the tools to raise funds
            easily, securely, and transparently.
          </p>

          <div className="flex w-full flex-col items-center gap-4 sm:w-auto sm:flex-row">
            <StartCampaignButton
              label="Start Your Campaign"
              leadingIcon="solar:add-circle-bold"
              leadingIconClassName="text-lg shrink-0"
              trailingIcon="solar:arrow-right-bold"
              trailingIconClassName="ml-2 shrink-0 transform transition-transform group-hover:translate-x-1"
              className="group inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-8 py-4 text-[15px] font-bold text-white shadow-lg shadow-primary/25 transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70 sm:w-auto dark:shadow-none"
            />
            <Link
              href="/campaigns"
              className="group inline-flex w-full items-center justify-center space-x-2 rounded-full border-2 border-primary bg-transparent px-8 py-4 text-[15px] font-bold text-heading transition hover:bg-lightprimary hover:text-primary sm:w-auto dark:border-surface dark:hover:border-primary dark:hover:bg-primary/15 dark:hover:text-primary"
            >
              <Icon icon="solar:magnifer-bold" className="text-lg" />
              <span>Explore Campaigns</span>
              <Icon
                icon="solar:arrow-right-bold"
                className="ml-2 transform transition-transform group-hover:translate-x-1"
              />
            </Link>
          </div>
        </div>

        <div className="relative z-10 mt-10 flex w-full justify-center lg:mt-0 lg:w-1/2 lg:justify-end">
          <div className="absolute inset-0 z-0 scale-105 rotate-3 transform rounded-[4rem] bg-lightprimary blur-sm dark:bg-primary/15" />
          <div className="absolute inset-0 z-0 scale-95 -rotate-2 transform rounded-[3rem] bg-primary/20" />

          <div className="absolute -left-4 -top-8 z-20 text-primary dark:text-primary">
            <svg
              width="40"
              height="40"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 2v4m0 12v4M4.93 4.93l2.83 2.83m8.48 8.48l2.83 2.83M2 12h4m12 0h4M4.93 19.07l2.83-2.83m8.48-8.48l2.83-2.83" />
            </svg>
          </div>
          <div className="absolute -bottom-4 right-10 z-20 text-primary dark:text-primary">
            <svg
              width="60"
              height="60"
              viewBox="0 0 100 100"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeDasharray="4 4"
            >
              <path d="M10,50 Q30,10 50,50 T90,50" />
            </svg>
          </div>

          <div className="relative z-10 w-full max-w-[450px] -rotate-2 transform rounded-3xl border border-border/80 bg-card/60 p-3 shadow-[0_8px_32px_0_var(--color-shadow-md)] backdrop-blur-xl transition-transform duration-500 hover:rotate-0 dark:bg-card/30">
            <img
              src="https://cms.hiilbox.com/about/fundraising_campaigns_in_action.png"
              alt="Make a Real Impact"
              className="h-auto w-full rounded-2xl object-cover"
            />
            <div className="absolute -right-4 -top-4 flex h-12 w-12 rotate-12 transform items-center justify-center rounded-xl border border-warning/30 bg-card shadow-md backdrop-blur-md">
              <span className="flex h-full w-full items-center justify-center rounded-xl bg-warning/20">
                <Icon
                  icon="solar:heart-bold"
                  className="text-xl text-warning"
                />
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}