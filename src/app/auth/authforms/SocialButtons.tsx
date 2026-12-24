
"use client";

import Image from "next/image";

interface SocialButtonsProps {
  title?: string;
  mode?: "login" | "signup";
  userType?: "donor" | "fundraiser";
}

export default function SocialButtons({
  title = "Or continue with email",
  mode = "login",
  userType = "donor",
}: SocialButtonsProps) {
  const providers = [
  {
    id: "google",
    name: "Google",
    icon: "/images/svgs/google-icon.svg",
  },
  // Facebook temporarily disabled
  // {
  //   id: "facebook",
  //   name: "Facebook",
  //   icon: "/images/svgs/facebook-icon.svg",
  // },
] as const;

  function handleSocialLogin(
    provider: "google" | "facebook"
  ) {
    const params = new URLSearchParams({ mode });

    if (mode === "signup") {
      params.set("user_type", userType);
    }

    window.location.assign(
      `/api/auth/social/${provider}?${params.toString()}`
    );
  }

 // Enable social authentication for local testing only
const socialLoginEnabled =
  process.env.NODE_ENV === "development";

if (!socialLoginEnabled) {
  return null;
}

// Fundraisers must use the existing registration form
if (mode === "signup" && userType === "fundraiser") {
  return null;
}
  return (
    <div className="mb-6 space-y-4">
      <div className="grid grid-cols-1 gap-3">
        {providers.map((provider) => (
          <button
            key={provider.id}
            type="button"
            onClick={() => handleSocialLogin(provider.id)}
            className="flex w-full items-center justify-center
              gap-3 rounded-xl border border-gray-200
              bg-white px-4 py-3 text-sm font-semibold
              text-gray-700 transition-all duration-200
              hover:border-[#01A14B] hover:bg-gray-50
              active:scale-[0.98]
              dark:border-gray-700 dark:bg-transparent
              dark:text-white dark:hover:bg-white/5"
          >
            <Image
              src={provider.icon}
              alt=""
              width={20}
              height={20}
            />

            Continue with {provider.name}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-3">
        <div className="h-px flex-1 bg-gray-200 dark:bg-gray-700" />

        <span className="whitespace-nowrap text-xs font-medium
          text-gray-500 dark:text-gray-400">
          {title}
        </span>

        <div className="h-px flex-1 bg-gray-200 dark:bg-gray-700" />
      </div>
    </div>
  );
}
