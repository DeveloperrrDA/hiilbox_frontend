"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CardBox from "@/app/components/shared/CardBox";
import { Button } from "@/components/ui/button";
import { Icon } from "@iconify/react";
import { dashboardRole, savedDashboardUser } from "@/lib/dashboard/roles";

type Category = {
  id: number;
  name: string;
  parent: number;
};

type LocationOption = {
  value: string;
  label: string;
};

type PersonOption = {
  id: number;
  name: string;
  email: string;
  image?: string;
};

type SuggestedOptionDraft = {
  amount: string;
  description: string;
  is_default: boolean;
};

type EditorSection = "basics" | "goal" | "options";
type SaveSuccessVariant = "review" | "draft" | "published";

type FormState = {
  title: string;
  description: string;
  story: string;
  category: string;
  sub_category: string;
  start_date: string;
  end_date: string;
  location: string;
  goal_amount: string;
  min_donation_amount: string;
  max_donation_amount: string;
  confirmation_title: string;
  confirmation_description: string;
  reaching_action: string;
  suggested_option_type: string;
  allow_custom_donation: string;
  is_featured: string;
  show_collaborator_list: string;
};

const DEFAULT_SUGGESTED_OPTIONS: SuggestedOptionDraft[] = [
  { amount: "10", description: "", is_default: false },
  { amount: "25", description: "", is_default: true },
  { amount: "50", description: "", is_default: false },
  { amount: "100", description: "", is_default: false },
];

const EDITOR_SECTIONS: ReadonlyArray<{
  key: EditorSection;
  label: string;
  icon: string;
}> = [
  { key: "basics", label: "Basic", icon: "solar:rocket-2-line-duotone" },
  { key: "goal", label: "Goal", icon: "solar:dollar-minimalistic-line-duotone" },
  { key: "options", label: "Options", icon: "solar:card-2-line-duotone" },
];

const BASICS_ERROR_KEYS = new Set([
  "title",
  "description",
  "story",
  "category",
  "sub_category",
  "start_date",
  "end_date",
  "location",
  "images",
  "video",
  "video_url",
  "collaborators",
]);

const GOAL_ERROR_KEYS = new Set([
  "goal_amount",
  "goal_type",
  "reaching_action",
  "suggested",
  "suggested_options",
  "suggested_option_type",
  "min_donation_amount",
  "max_donation_amount",
  "allow_custom_donation",
]);

const MODAL_CLOSE_SVG = (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    aria-hidden="true"
    className="h-4 w-4 stroke-current"
  >
    <path
      d="M5.5 5.5L14.5 14.5M14.5 5.5L5.5 14.5"
      strokeWidth="1.75"
      strokeLinecap="round"
    />
  </svg>
);

const MODAL_RAYS_SVG = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className="pointer-events-none absolute left-2 top-2 h-5 w-5 text-primary-400"
  >
    <path
      d="M11 4V1.5M5.5 6.5L3.5 4.5M4 12H1.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

const MODAL_MEGAPHONE_SVG = (
  <svg
    viewBox="0 0 36 36"
    fill="none"
    aria-hidden="true"
    className="h-9 w-9 text-primary"
  >
    <path
      d="M26.8 7.4C27.5 7.05 28.35 7.56 28.35 8.35V24.15C28.35 24.94 27.5 25.45 26.8 25.1L16.4 19.9H10.75C8.96 19.9 7.5 18.44 7.5 16.65V15.85C7.5 14.06 8.96 12.6 10.75 12.6H16.4L26.8 7.4Z"
      fill="currentColor"
    />
    <path
      d="M11.6 20.4L13.35 26.35C13.62 27.27 14.58 27.79 15.5 27.52C16.42 27.25 16.94 26.29 16.67 25.37L15.15 20.2"
      fill="currentColor"
      fillOpacity="0.72"
    />
    <path
      d="M30.75 13.5C31.65 14.45 31.65 18.05 30.75 19"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
  </svg>
);

function resolveSectionForErrors(
  errors: Record<string, string>
): EditorSection | null {
  const keys = Object.keys(errors);
  if (keys.length === 0) return null;

  if (
    keys.some(
      (k) =>
        BASICS_ERROR_KEYS.has(k) ||
        k.startsWith("images.") ||
        k.startsWith("video.")
    )
  ) {
    return "basics";
  }

  if (
    keys.some(
      (k) => GOAL_ERROR_KEYS.has(k) || k.startsWith("suggested_options.")
    )
  ) {
    return "goal";
  }

  if (
    keys.some(
      (k) =>
        k === "faqs" ||
        k.startsWith("faqs.") ||
        k === "confirmation_title" ||
        k === "confirmation_description"
    )
  ) {
    return "options";
  }

  return null;
}

function readPositiveId(value: any): string {
  const raw = value?.id ?? value?.term_id ?? value;
  if (raw === null || raw === undefined || raw === "") return "";
  const num = Number(raw);
  if (Number.isFinite(num)) {
    return num > 0 ? String(Math.trunc(num)) : "";
  }
  const str = String(raw).trim();
  return str && str !== "0" ? str : "";
}

function readPositiveAmount(value: any, fallback = ""): string {
  if (value === null || value === undefined || value === "") return fallback;
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return String(num);
}

function readDate(value: any): string {
  if (!value) return "";
  const text = String(value).trim();
  if (!text || text.startsWith("0000-00-00")) return "";
  return text.length >= 10 ? text.slice(0, 10) : text;
}

function isTruthyFlag(value: any): boolean {
  return (
    value === true ||
    value === 1 ||
    String(value ?? "").trim().toLowerCase() === "true" ||
    String(value ?? "").trim() === "1"
  );
}

function uploadFormDataWithProgress(
  url: string,
  accessToken: string,
  formData: FormData,
  onProgress: (percent: number) => void
): Promise<{ ok: boolean; status: number; data: any }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    xhr.setRequestHeader("Authorization", `Bearer ${accessToken}`);
    xhr.setRequestHeader("Accept", "application/json");

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(
          100,
          Math.max(0, Math.round((event.loaded / event.total) * 100))
        );
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      let parsed: any = null;
      try {
        parsed = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        parsed = null;
      }
      resolve({
        ok: xhr.status >= 200 && xhr.status < 300,
        status: xhr.status,
        data: parsed,
      });
    };

    xhr.onerror = () => {
      reject(new Error("Network error occurred while uploading media."));
    };

    xhr.onabort = () => {
      reject(new Error("Media upload was cancelled."));
    };

    xhr.send(formData);
  });
}

const MAX_IMAGE_DIMENSION = 1080;
const IMAGE_QUALITY = 0.85;

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Unable to decode image: ${file.name}`));
    };

    img.src = objectUrl;
  });
}

async function optimizeImageFile(file: File): Promise<File> {
  if (
    !file.type.startsWith("image/") ||
    file.type === "image/svg+xml" ||
    file.type === "image/gif"
  ) {
    return file;
  }

  try {
    const img = await loadImageElement(file);
    const origWidth = img.naturalWidth || img.width;
    const origHeight = img.naturalHeight || img.height;

    if (!origWidth || !origHeight) {
      return file;
    }

    let targetWidth = origWidth;
    let targetHeight = origHeight;

    if (origWidth >= origHeight && origWidth > MAX_IMAGE_DIMENSION) {
      targetWidth = MAX_IMAGE_DIMENSION;
      targetHeight = Math.round((origHeight * MAX_IMAGE_DIMENSION) / origWidth);
    } else if (origHeight > origWidth && origHeight > MAX_IMAGE_DIMENSION) {
      targetHeight = MAX_IMAGE_DIMENSION;
      targetWidth = Math.round((origWidth * MAX_IMAGE_DIMENSION) / origHeight);
    } else {
      return file;
    }

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const outputMime =
      file.type === "image/jpeg" || file.type === "image/jpg"
        ? "image/jpeg"
        : "image/webp";

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, outputMime, IMAGE_QUALITY)
    );

    if (!blob) return file;

    const ext = outputMime === "image/jpeg" ? ".jpg" : ".webp";
    const baseName = file.name.replace(/\.[^/.]+$/, "") || "campaign-image";
    const optimizedFile = new File([blob], `${baseName}${ext}`, {
      type: outputMime,
      lastModified: Date.now(),
    });

    return optimizedFile.size < file.size ||
      origWidth > MAX_IMAGE_DIMENSION ||
      origHeight > MAX_IMAGE_DIMENSION
      ? optimizedFile
      : file;
  } catch {
    return file;
  }
}

export default function CampaignEditor({ id }: { id: string }) {
  const router = useRouter();
  const [isAdmin, setIsAdmin] = useState(() =>
    typeof window !== "undefined"
      ? dashboardRole(savedDashboardUser()) === "admin"
      : false
  );

  const [loading, setLoading] = useState(true);
  const [savingMode, setSavingMode] = useState<"draft" | "publish" | null>(null);
  const saving = savingMode !== null;
  const [successModal, setSuccessModal] = useState<SaveSuccessVariant | null>(
    null
  );
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [categories, setCategories] = useState<Category[]>([]);
  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [campaignStatus, setCampaignStatus] = useState("");
  const [isPaused, setIsPaused] = useState(false);
  const [isHidden, setIsHidden] = useState(false);
  const [isEnded, setIsEnded] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [selectedAction, setSelectedAction] = useState("");
  const [section, setSection] = useState<EditorSection>("basics");

  const [faqs, setFaqs] = useState<Array<{ question: string; answer: string }>>(
    []
  );
  const [images, setImages] = useState<any[]>([]);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [imageUploadProgress, setImageUploadProgress] = useState<number | null>(
    null
  );
  const [optimizingImages, setOptimizingImages] = useState(false);

  const [video, setVideo] = useState<any | null>(null);
  const [hadInitialVideo, setHadInitialVideo] = useState(false);
  const [videoUrl, setVideoUrl] = useState("");
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [videoUploadProgress, setVideoUploadProgress] = useState<number | null>(
    null
  );

  const [fundraiser, setFundraiser] = useState<PersonOption | null>(null);
  const [collaboratorOptions, setCollaboratorOptions] = useState<
    PersonOption[]
  >([]);
  const [selectedCollaborators, setSelectedCollaborators] = useState<
    PersonOption[]
  >([]);
  const [collaboratorSearch, setCollaboratorSearch] = useState("");

  const [suggestedOptions, setSuggestedOptions] = useState<
    SuggestedOptionDraft[]
  >(DEFAULT_SUGGESTED_OPTIONS);
  const [editingSuggestedIndex, setEditingSuggestedIndex] = useState<
    number | null
  >(null);

  const [form, setForm] = useState<FormState>({
    title: "",
    description: "",
    story: "",
    category: "",
    sub_category: "",
    start_date: "",
    end_date: "",
    location: "",
    goal_amount: "",
    min_donation_amount: "1",
    max_donation_amount: "10000",
    confirmation_title: "",
    confirmation_description: "",
    reaching_action: "continue",
    suggested_option_type: "amount-only",
    allow_custom_donation: "true",
    is_featured: "false",
    show_collaborator_list: "false",
  });

  const clearFieldError = (key: string) => {
    setFieldErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const set = (key: keyof FormState, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    clearFieldError(key);
  };

  const updateSuggestedOption = (
    index: number,
    patch: Partial<SuggestedOptionDraft>
  ) => {
    setSuggestedOptions((current) =>
      current.map((item, idx) => {
        if (patch.is_default === true) {
          return idx === index
            ? { ...item, ...patch, is_default: true }
            : { ...item, is_default: false };
        }
        return idx === index ? { ...item, ...patch } : item;
      })
    );
    clearFieldError("suggested");
    clearFieldError("suggested_options");
  };

  const addSuggestedOption = () => {
    setSuggestedOptions((current) => {
      const next: SuggestedOptionDraft[] = [
        ...current,
        {
          amount: "",
          description: "",
          is_default: current.length === 0,
        },
      ];
      setEditingSuggestedIndex(next.length - 1);
      return next;
    });
    clearFieldError("suggested");
    clearFieldError("suggested_options");
  };

  const removeSuggestedOption = (index: number) => {
    setSuggestedOptions((current) => {
      const removedWasDefault = current[index]?.is_default;
      const filtered = current.filter((_, idx) => idx !== index);
      if (
        removedWasDefault &&
        filtered.length > 0 &&
        !filtered.some((x) => x.is_default)
      ) {
        filtered[0] = { ...filtered[0], is_default: true };
      }
      return filtered;
    });

    setEditingSuggestedIndex((current) => {
      if (current === null) return null;
      if (current === index) return null;
      if (current > index) return current - 1;
      return current;
    });
    clearFieldError("suggested");
    clearFieldError("suggested_options");
  };

  useEffect(() => {
    const accessToken = localStorage.getItem("access_token") || "";
    if (!accessToken) {
      setError("Please sign in to edit this campaign.");
      setLoading(false);
      return;
    }

    const isAdminUser = dashboardRole(savedDashboardUser()) === "admin";
    setIsAdmin(isAdminUser);

    const headers = { Authorization: `Bearer ${accessToken}` };
    const campaignEndpoint = isAdminUser
      ? `/api/admin/growfund/campaigns/${id}`
      : `/api/dashboard/campaigns/${id}`;

    let cancelled = false;

    Promise.all([
      fetch(campaignEndpoint, {
        headers,
        cache: "no-store",
      }).then(async (response) => {
        const data: any = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(data?.message || "Unable to load campaign.");
        }
        return data;
      }),

      fetch("/api/campaigns/categories", {
        headers,
        cache: "no-store",
      })
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null),

      fetch("/api/campaigns/locations?include_rest_of_the_world=true", {
        headers,
        cache: "no-store",
      })
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null),

      fetch("/api/campaigns/collaborators?page=1&per_page=100", {
        headers,
        cache: "no-store",
      })
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null),
    ])
      .then(
        ([
          campaignResponse,
          categoryResponse,
          locationResponse,
          collaboratorResponse,
        ]: any[]) => {
          if (cancelled) return;

          const campaign = campaignResponse?.data || {};

          setCampaignStatus(String(campaign.status ?? ""));
          setIsPaused(isTruthyFlag(campaign.is_paused));
          setIsHidden(isTruthyFlag(campaign.is_hidden));
          setIsEnded(isTruthyFlag(campaign.is_ended));

          const rawCategories = Array.isArray(categoryResponse?.data)
            ? categoryResponse.data
            : [];
          const normalizedCategories: Category[] = [];

          const addCategory = (item: any, fallbackParent = 0) => {
            if (!item || typeof item !== "object") return;

            const categoryId = Number(
              item.id ?? item.term_id ?? item.value ?? 0
            );
            const categoryName = String(
              item.name ?? item.label ?? item.title ?? ""
            ).trim();

            if (!categoryId || !categoryName) return;

            const parentId = Number(
              item.parent ??
                item.parent_id ??
                item.parent?.id ??
                fallbackParent ??
                0
            );

            if (!normalizedCategories.some((cat) => cat.id === categoryId)) {
              normalizedCategories.push({
                id: categoryId,
                name: categoryName,
                parent: parentId,
              });
            }

            const childrenList = Array.isArray(item.children)
              ? item.children
              : Array.isArray(item.sub_categories)
                ? item.sub_categories
                : Array.isArray(item.subcategories)
                  ? item.subcategories
                  : [];

            for (const child of childrenList) {
              addCategory(child, categoryId);
            }
          };

          for (const category of rawCategories) {
            addCategory(category);
          }
          setCategories(normalizedCategories);

          const countries = Array.isArray(locationResponse?.data)
            ? locationResponse.data
            : [];
          const locationOptions: LocationOption[] = [];

          for (const country of countries) {
            const countryCode = String(country?.value ?? "").trim();
            const countryName = String(country?.label ?? "").trim();
            if (!countryCode || !countryName) continue;

            const states = Array.isArray(country?.states) ? country.states : [];
            for (const state of states) {
              const stateId = String(state?.value ?? "").trim();
              const stateName = String(state?.label ?? "").trim();
              if (!stateId || !stateName) continue;

              locationOptions.push({
                value: `${countryCode}:${stateId}`,
                label: `${countryName} — ${stateName}`,
              });
            }
          }

          if (
            campaign.location &&
            !locationOptions.some(
              (item) => item.value === String(campaign.location)
            )
          ) {
            locationOptions.push({
              value: String(campaign.location),
              label: String(campaign.location_label ?? campaign.location),
            });
          }

          locationOptions.sort((a, b) => a.label.localeCompare(b.label));
          setLocations(locationOptions);

          const rawFundraiser =
            campaign.fundraiser ?? campaign.author ?? campaign.user ?? null;

          if (rawFundraiser) {
            setFundraiser({
              id: Number(
                rawFundraiser.id ??
                  rawFundraiser.ID ??
                  campaign.fundraiser_id ??
                  campaign.author_id ??
                  0
              ),
              name: String(
                rawFundraiser.name ??
                  rawFundraiser.display_name ??
                  rawFundraiser.full_name ??
                  [rawFundraiser.first_name, rawFundraiser.last_name]
                    .filter(Boolean)
                    .join(" ") ??
                  ""
              ),
              email: String(
                rawFundraiser.email ?? rawFundraiser.user_email ?? ""
              ),
              image: String(
                rawFundraiser.image ??
                  rawFundraiser.avatar ??
                  rawFundraiser.avatar_url ??
                  ""
              ),
            });
          }

          const personFrom = (item: any): PersonOption => ({
            id: Number(item?.id ?? item?.ID ?? item?.user_id ?? 0),
            name: String(
              item?.name ??
                item?.display_name ??
                item?.full_name ??
                [item?.first_name, item?.last_name]
                  .filter(Boolean)
                  .join(" ") ??
                item?.username ??
                ""
            ),
            email: String(item?.email ?? item?.user_email ?? ""),
            image: String(
              item?.image ?? item?.avatar ?? item?.avatar_url ?? ""
            ),
          });

          const collaboratorRows =
            collaboratorResponse?.data?.results ??
            collaboratorResponse?.data?.items ??
            collaboratorResponse?.data ??
            collaboratorResponse?.results ??
            collaboratorResponse?.items ??
            [];

          setCollaboratorOptions(
            Array.isArray(collaboratorRows)
              ? collaboratorRows
                  .map(personFrom)
                  .filter((person: PersonOption) => person.id > 0)
              : []
          );

          setSelectedCollaborators(
            Array.isArray(campaign.collaborators)
              ? campaign.collaborators
                  .map(personFrom)
                  .filter((person: PersonOption) => person.id > 0)
              : []
          );

          const rawVideo = Array.isArray(campaign.video)
            ? campaign.video[0]
            : campaign.video;
          const initialAttachmentId = readPositiveId(
            rawVideo?.id ?? rawVideo?.media_id ?? rawVideo?.attachment_id
          );

          if (rawVideo && typeof rawVideo === "object" && initialAttachmentId) {
            setVideo(rawVideo);
            setHadInitialVideo(true);
            setVideoUrl(String(campaign.video_url ?? ""));
          } else {
            setVideo(null);
            setHadInitialVideo(false);
            setVideoUrl(String(campaign.video_url ?? rawVideo?.url ?? ""));
          }

          const parsedSuggested: SuggestedOptionDraft[] = Array.isArray(
            campaign.suggested_options
          )
            ? campaign.suggested_options
                .map((item: any): SuggestedOptionDraft | null => {
                  const rawAmt =
                    item && typeof item === "object" ? item.amount : item;
                  const numAmt = Number(rawAmt);
                  if (!Number.isFinite(numAmt) || numAmt <= 0) return null;
                  return {
                    amount: String(numAmt),
                    description:
                      item && typeof item === "object"
                        ? String(item.description ?? "")
                        : "",
                    is_default:
                      item && typeof item === "object"
                        ? isTruthyFlag(item.is_default)
                        : false,
                  };
                })
                .filter(
                  (
                    item: SuggestedOptionDraft | null
                  ): item is SuggestedOptionDraft => item !== null
                )
            : [];

          if (parsedSuggested.length > 0) {
            if (!parsedSuggested.some((opt) => opt.is_default)) {
              const fallbackIdx = Math.min(1, parsedSuggested.length - 1);
              parsedSuggested[fallbackIdx] = {
                ...parsedSuggested[fallbackIdx],
                is_default: true,
              };
            }
            setSuggestedOptions(parsedSuggested);
          } else {
            setSuggestedOptions(DEFAULT_SUGGESTED_OPTIONS);
          }
          setEditingSuggestedIndex(null);

          const hydratedGoal = readPositiveAmount(
            campaign.goal_amount ?? campaign.goal,
            ""
          );
          const hydratedMin = readPositiveAmount(
            campaign.min_donation_amount,
            "1"
          );
          const hydratedMax = readPositiveAmount(
            campaign.max_donation_amount,
            hydratedGoal || "10000"
          );

          setForm({
            title: String(campaign.title ?? ""),
            description: String(campaign.description ?? ""),
            story: String(campaign.story ?? campaign.description ?? ""),
            category: readPositiveId(campaign.category ?? campaign.category_id),
            sub_category: readPositiveId(
              campaign.sub_category ?? campaign.sub_category_id
            ),
            start_date: readDate(campaign.start_date ?? campaign.launch_date),
            end_date: readDate(campaign.end_date ?? campaign.deadline),
            location: String(campaign.location ?? ""),
            goal_amount: hydratedGoal,
            min_donation_amount: hydratedMin,
            max_donation_amount: hydratedMax,
            confirmation_title: String(campaign.confirmation_title ?? ""),
            confirmation_description: String(
              campaign.confirmation_description ?? ""
            ),
            reaching_action: String(campaign.reaching_action || "continue"),
            suggested_option_type: String(
              campaign.suggested_option_type || "amount-only"
            ),
            allow_custom_donation: String(
              campaign.allow_custom_donation ?? true
            ),
            is_featured: String(isTruthyFlag(campaign.is_featured)),
            show_collaborator_list: String(
              isTruthyFlag(campaign.show_collaborator_list)
            ),
          });

          const rawImages = Array.isArray(campaign.images)
            ? campaign.images
            : Array.isArray(campaign.gallery)
              ? campaign.gallery
              : [];
          setImages(rawImages);

          const rawFaqs = Array.isArray(campaign.faqs) ? campaign.faqs : [];
          setFaqs(
            rawFaqs.map((faq: any) => ({
              question: String(faq?.question ?? faq?.title ?? ""),
              answer: String(faq?.answer ?? faq?.description ?? ""),
            }))
          );
        }
      )
      .catch((reason) => {
        if (!cancelled) {
          setError(
            reason instanceof Error
              ? reason.message
              : "Unable to load campaign."
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  const parents = useMemo(
    () => categories.filter((category) => category.parent === 0),
    [categories]
  );
  const children = useMemo(
    () =>
      categories.filter(
        (category) => category.parent === Number(form.category)
      ),
    [categories, form.category]
  );

  async function uploadMedia(
    files: FileList | null,
    kind: "images" | "video"
  ) {
    if (!files?.length) return;

    const accessToken = localStorage.getItem("access_token") || "";
    if (!accessToken) return;

    setError("");

    if (kind === "images") {
      setUploadingImages(true);
      setOptimizingImages(true);
      setImageUploadProgress(0);
    } else {
      setUploadingVideo(true);
      setVideoUploadProgress(0);
    }

    try {
      const rawFiles = kind === "video" ? [files[0]] : Array.from(files);
      const preparedFiles =
        kind === "images"
          ? await Promise.all(rawFiles.map((file) => optimizeImageFile(file)))
          : rawFiles;

      if (kind === "images") {
        setOptimizingImages(false);
      }

      const body = new FormData();
      preparedFiles.forEach((file) => {
        body.append("images[]", file);
      });

      const { ok, data } = await uploadFormDataWithProgress(
        "/api/campaigns/media",
        accessToken,
        body,
        (pct) => {
          if (kind === "images") {
            setImageUploadProgress(pct);
          } else {
            setVideoUploadProgress(pct);
          }
        }
      );

      if (!ok) {
        throw new Error(
          data?.message ||
            (kind === "video" ? "Video upload failed." : "Image upload failed.")
        );
      }

      const uploaded = Array.isArray(data?.images)
        ? data.images
        : Array.isArray(data?.data?.images)
          ? data.data.images
          : [];

      if (!uploaded.length) {
        throw new Error(
          kind === "video" ? "Video upload failed." : "Image upload failed."
        );
      }

      if (kind === "video") {
        setVideo(uploaded[0]);
        setVideoUrl("");
        clearFieldError("video");
      } else {
        setImages((current) => [...current, ...uploaded]);
        clearFieldError("images");
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : kind === "video"
            ? "Video upload failed."
            : "Image upload failed."
      );
    } finally {
      if (kind === "images") {
        setOptimizingImages(false);
        setUploadingImages(false);
        setImageUploadProgress(null);
      } else {
        setUploadingVideo(false);
        setVideoUploadProgress(null);
      }
    }
  }

  function validate(mode: "draft" | "publish") {
    const errors: Record<string, string> = {};

    const nonEmptySuggested = suggestedOptions.filter(
      (opt) => opt.amount.trim() !== ""
    );
    const hasInvalidSuggested = suggestedOptions.some((opt) => {
      const trimmed = opt.amount.trim();
      if (!trimmed) return mode === "publish";
      const n = Number(trimmed);
      return !Number.isFinite(n) || n < 1;
    });

    if (hasInvalidSuggested) {
      errors.suggested = "Each suggested donation amount must be at least $1.";
      const badIdx = suggestedOptions.findIndex((opt) => {
        const n = Number(opt.amount.trim());
        return !opt.amount.trim() || !Number.isFinite(n) || n < 1;
      });
      if (badIdx !== -1) {
        setEditingSuggestedIndex(badIdx);
      }
    }

    const cleanedSuggested = nonEmptySuggested
      .map((opt) => ({
        amount: Number(opt.amount.trim()),
        description: opt.description.trim(),
        is_default: opt.is_default,
      }))
      .filter((opt) => Number.isFinite(opt.amount) && opt.amount >= 1);

    if (
      cleanedSuggested.length > 0 &&
      !cleanedSuggested.some((opt) => opt.is_default)
    ) {
      const fallbackIdx = Math.min(1, cleanedSuggested.length - 1);
      cleanedSuggested[fallbackIdx] = {
        ...cleanedSuggested[fallbackIdx],
        is_default: true,
      };
    }

    if (
      form.start_date &&
      form.end_date &&
      form.end_date <= form.start_date
    ) {
      errors.end_date = "End date must be after the launch date.";
    }

    if (mode === "publish") {
      if (!form.title.trim()) errors.title = "Campaign title is required.";
      if (!form.description.trim()) {
        errors.description = "Short description is required.";
      }
      if (!form.story.trim()) errors.story = "Campaign story is required.";
      if (!form.category) errors.category = "Select a category.";
      if (!form.location) errors.location = "Select a location.";

      if (
        !Number.isFinite(Number(form.goal_amount)) ||
        Number(form.goal_amount) <= 0
      ) {
        errors.goal_amount = "Enter a goal greater than zero.";
      }

      if (!form.end_date && !errors.end_date) {
        errors.end_date = "Select an end date.";
      }

      if (!cleanedSuggested.length && !errors.suggested) {
        errors.suggested = "Add at least one suggested donation amount.";
      }
    }

    const hasGoalEntered =
      form.goal_amount.trim() !== "" && Number(form.goal_amount) > 0;
    const min = Number(form.min_donation_amount);
    const max = Number(form.max_donation_amount);

    if (form.min_donation_amount && (!Number.isFinite(min) || min < 1)) {
      errors.min_donation_amount = "Minimum donation must be at least $1.";
    }

    if (mode === "publish" || hasGoalEntered) {
      if (form.max_donation_amount && (!Number.isFinite(max) || max <= 0)) {
        errors.max_donation_amount = "Enter a valid maximum donation.";
      }

      if (
        Number.isFinite(min) &&
        Number.isFinite(max) &&
        max > 0 &&
        max <= min
      ) {
        errors.max_donation_amount =
          "Maximum donation (matched to Target Goal) must be greater than Min Amount.";
      }
    }

    const cleanedFaqs: Array<{ question: string; answer: string }> = [];
    faqs.forEach((faq, idx) => {
      const q = faq.question.trim();
      const a = faq.answer.trim();
      if (!q && !a) return;

      if (mode === "publish") {
        if (!q) {
          errors[`faqs.${idx}.question`] =
            "Enter a question or remove this FAQ.";
        }
        if (!a) {
          errors[`faqs.${idx}.answer`] = "Enter an answer or remove this FAQ.";
        }
      }
      cleanedFaqs.push({ question: q, answer: a });
    });

    setFieldErrors(errors);

    return {
      valid: Object.keys(errors).length === 0,
      errors,
      suggestedOptionsPayload: cleanedSuggested,
      cleanedFaqs,
    };
  }

  async function saveCampaign(mode: "draft" | "publish") {
    const accessToken = localStorage.getItem("access_token") || "";
    if (!accessToken) {
      setError("Please sign in to edit this campaign.");
      return;
    }

    const result = validate(mode);
    if (!result.valid) {
      const targetTab = resolveSectionForErrors(result.errors);
      if (targetTab) setSection(targetTab);
      const firstError = Object.values(result.errors)[0];
      setError(
        firstError || "Please review the highlighted fields before saving."
      );
      return;
    }

    setSavingMode(mode);
    setError("");

    try {
      const parsedGoal = Number(form.goal_amount);
      const parsedMin = Number(form.min_donation_amount);
      const safeMin =
        Number.isFinite(parsedMin) && parsedMin >= 1 ? parsedMin : 1;

      const parsedMax = Number(form.max_donation_amount);
      const safeMax =
        Number.isFinite(parsedMax) && parsedMax > safeMin
          ? parsedMax
          : Number.isFinite(parsedGoal) && parsedGoal > safeMin
            ? parsedGoal
            : Math.max(safeMin + 1, 10000);

      const payload: Record<string, any> = {
        title: form.title.trim() || "Untitled",
        description: form.description.trim(),
        story: form.story.trim(),
        location: form.location,
        has_goal: true,
        goal_type: "raised-amount",
        reaching_action: form.reaching_action,
        allow_custom_donation: form.allow_custom_donation === "true",
        min_donation_amount: String(safeMin),
        max_donation_amount: String(safeMax),
        suggested_option_type: form.suggested_option_type,
        suggested_options: result.suggestedOptionsPayload,
        images: images
          .map((image: any) => Number(image?.id ?? image?.media_id ?? image))
          .filter((value: number) => Number.isFinite(value) && value > 0),
        is_featured: form.is_featured === "true",
        collaborators: selectedCollaborators.map((person) => person.id),
        show_collaborator_list: form.show_collaborator_list === "true",
        confirmation_title: form.confirmation_title.trim(),
        confirmation_description: form.confirmation_description.trim(),
        faqs: result.cleanedFaqs,
        status:
          mode === "draft" ? "draft" : isAdmin ? "published" : "pending",
      };

      const parsedCategory = Number(form.category);
      if (Number.isInteger(parsedCategory) && parsedCategory >= 1) {
        payload.category = parsedCategory;
      }

      const parsedSubCategory = Number(form.sub_category);
      if (Number.isInteger(parsedSubCategory) && parsedSubCategory >= 1) {
        payload.sub_category = parsedSubCategory;
      }

      if (Number.isFinite(parsedGoal) && parsedGoal >= 1) {
        payload.goal_amount = parsedGoal;
      }

      if (form.start_date) {
        payload.start_date = `${form.start_date} 00:00:00`;
      }

      if (form.end_date) {
        payload.end_date = `${form.end_date} 23:59:59`;
      }

      if (fundraiser?.id) {
        payload.fundraiser_id = String(fundraiser.id);
      }

      const resolvedVideoId = readPositiveId(
        video?.id ?? video?.media_id ?? video?.attachment_id
      );

      if (resolvedVideoId) {
        const resolvedPoster =
          typeof video?.poster === "object"
            ? (video?.poster?.id ?? video?.poster?.url ?? "")
            : (video?.poster ?? "");

        payload.video = {
          id: resolvedVideoId,
          poster: String(resolvedPoster),
        };
      } else if (hadInitialVideo) {
        payload.video = [];
      }

      if (videoUrl.trim() && !resolvedVideoId) {
        payload.video_url = videoUrl.trim();
      }

      const response = await fetch(`/api/dashboard/campaigns/${id}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const data: any = await response.json().catch(() => null);

      if (!response.ok) {
        const rawDetails =
          data?.details ?? data?.data?.details ?? data?.data?.params;

        if (rawDetails && typeof rawDetails === "object") {
          const normalized: Record<string, string> = {};
          for (const [key, value] of Object.entries(rawDetails)) {
            normalized[key] = Array.isArray(value)
              ? value.join(" ")
              : String(value);
          }
          setFieldErrors(normalized);
          const targetTab = resolveSectionForErrors(normalized);
          if (targetTab) setSection(targetTab);
        }

        throw new Error(data?.message || "Unable to update campaign.");
      }

      sessionStorage.setItem("growfund_campaign_updated", id);
      setCampaignStatus(String(payload.status));
      setHadInitialVideo(Boolean(resolvedVideoId));

      const nextModalVariant: SaveSuccessVariant =
        mode === "draft" ? "draft" : isAdmin ? "published" : "review";

      setSuccessModal(nextModalVariant);
      router.refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to update campaign."
      );
    } finally {
      setSavingMode(null);
    }
  }

  async function campaignAction(
    action: "pause" | "resume" | "ended" | "hidden" | "visible"
  ) {
    const accessToken = localStorage.getItem("access_token") || "";
    if (!accessToken || actionBusy) return;

    setActionBusy(true);
    setError("");

    try {
      const response = await fetch(
        `/api/admin/growfund/campaign/${id}/update-secondary-status`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ status: action }),
        }
      );

      const data: any = await response.json().catch(() => null);

      if (!response.ok || data?.success === false) {
        throw new Error(data?.message || "Unable to update campaign status.");
      }

      if (action === "pause") setIsPaused(true);
      if (action === "resume") setIsPaused(false);
      if (action === "hidden") setIsHidden(true);
      if (action === "visible") setIsHidden(false);
      if (action === "ended") setIsEnded(true);

      router.refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to update campaign status."
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function deleteCampaign() {
    const accessToken = localStorage.getItem("access_token") || "";
    if (!accessToken || actionBusy) return;

    if (!window.confirm("Move this campaign to trash?")) return;

    setActionBusy(true);
    setError("");

    try {
      const deleteEndpoint = isAdmin
        ? `/api/admin/growfund/campaign/${id}/delete`
        : `/api/dashboard/campaigns/${id}/delete`;

      const response = await fetch(deleteEndpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
      });

      const data: any = await response.json().catch(() => null);

      if (!response.ok || data?.success === false) {
        throw new Error(data?.message || "Unable to delete campaign.");
      }

      router.push("/dashboard/campaigns");
      router.refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to delete campaign."
      );
      setActionBusy(false);
    }
  }

  async function applyCampaignAction() {
    if (!selectedAction || actionBusy) return;

    if (selectedAction === "delete") {
      await deleteCampaign();
      return;
    }

    await campaignAction(
      selectedAction as "pause" | "resume" | "ended" | "hidden" | "visible"
    );
    setSelectedAction("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    await saveCampaign("publish");
  }

  if (loading) {
    return (
      <CardBox className="rounded-2xl border border-border bg-card text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)]">
        <div className="py-12 text-center text-sm text-muted-foreground">
          Loading campaign…
        </div>
      </CardBox>
    );
  }

  const imageUrl = (image: any) =>
    String(
      image?.url ??
        image?.src ??
        image?.source_url ??
        image?.sizes?.medium?.url ??
        image?.sizes?.medium ??
        ""
    );

  const suggestedErrorMsg =
    fieldErrors.suggested || fieldErrors.suggested_options;
    return (
    <form
      onSubmit={submit}
      className="min-h-screen bg-surface-subtle text-foreground dark:bg-background"
    >
      {/* Sticky Editor Top Bar */}
      <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 py-3.5 text-card-foreground shadow-[0_1px_3px_var(--color-shadow-light)] sm:px-5 sm:py-4">
        <div className="flex items-center gap-2.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Back to campaigns"
            onClick={() => router.push("/dashboard/campaigns")}
            className="text-foreground hover:bg-surface-subtle hover:text-heading dark:hover:bg-dark/60"
          >
            <Icon icon="solar:arrow-left-linear" height={19} />
          </Button>
          <h2 className="text-lg font-bold text-heading sm:text-xl">
            Edit Campaign
          </h2>
        </div>

        {/* Section Switcher */}
        <div className="flex items-center gap-1.5 rounded-xl border border-border bg-surface-subtle p-1 dark:bg-dark/55">
          {EDITOR_SECTIONS.map((tab) => {
            const active = section === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setSection(tab.key)}
                className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors sm:gap-2 sm:px-4 sm:py-2 sm:text-sm ${
                  active
                    ? "bg-card text-link shadow-[0_1px_3px_var(--color-shadow-light)]"
                    : "text-muted-foreground hover:text-heading"
                }`}
              >
                <Icon icon={tab.icon} height={17} className="shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Save / Preview Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            asChild
            className="border-border bg-card text-foreground hover:bg-surface-subtle hover:text-heading dark:bg-dark/45 dark:hover:bg-dark/75"
          >
            <Link href={`/campaign/${id}`}>
              <span>Preview</span>
              <Icon icon="solar:square-arrow-right-up-linear" height={16} />
            </Link>
          </Button>

          {!isAdmin ? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={saving || uploadingImages || uploadingVideo}
                onClick={() => void saveCampaign("draft")}
                className="border-border bg-card text-foreground hover:bg-surface-subtle hover:text-heading dark:bg-dark/45 dark:hover:bg-dark/75"
              >
                {savingMode === "draft" ? (
                  <>
                    <Icon
                      icon="solar:refresh-line-duotone"
                      height={16}
                      className="animate-spin text-link"
                    />
                    <span>Saving draft…</span>
                  </>
                ) : (
                  <span>Save Draft</span>
                )}
              </Button>

              <Button
                type="button"
                disabled={saving || uploadingImages || uploadingVideo}
                onClick={() => void saveCampaign("publish")}
                className="bg-primary font-semibold text-white hover:bg-primary-hover"
              >
                {savingMode === "publish" ? (
                  <>
                    <Icon
                      icon="solar:refresh-line-duotone"
                      height={16}
                      className="animate-spin"
                    />
                    <span>Submitting…</span>
                  </>
                ) : (
                  <span>Submit for Review</span>
                )}
              </Button>
            </>
          ) : campaignStatus.toLowerCase() === "draft" ? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={saving || uploadingImages || uploadingVideo}
                onClick={() => void saveCampaign("draft")}
                className="border-border bg-card text-foreground hover:bg-surface-subtle hover:text-heading dark:bg-dark/45 dark:hover:bg-dark/75"
              >
                {savingMode === "draft" ? "Saving draft…" : "Save Draft"}
              </Button>

              <Button
                type="button"
                disabled={saving || uploadingImages || uploadingVideo}
                onClick={() => void saveCampaign("publish")}
                className="bg-primary font-semibold text-white hover:bg-primary-hover"
              >
                {savingMode === "publish" ? "Publishing…" : "Publish"}
              </Button>
            </>
          ) : (
            <Button
              type="button"
              disabled={saving || uploadingImages || uploadingVideo}
              onClick={() => void saveCampaign("publish")}
              className="bg-primary font-semibold text-white hover:bg-primary-hover"
            >
              {savingMode === "publish" ? "Saving…" : "Save Changes"}
            </Button>
          )}
        </div>
      </div>

      <div className="mx-auto max-w-6xl p-4 sm:p-5 lg:p-8">
        {error ? (
          <div className="mb-5 flex items-center gap-2.5 rounded-xl border border-error/30 bg-badge-error px-4 py-3 text-sm font-medium text-badge-error-text">
            <Icon
              icon="solar:danger-circle-line-duotone"
              height={18}
              className="shrink-0"
            />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="mb-5 flex items-center gap-2.5 rounded-xl border border-warning/30 bg-badge-warning px-4 py-3 text-sm text-badge-warning-text">
          <Icon
            icon="solar:info-circle-line-duotone"
            height={18}
            className="shrink-0"
          />
          <span>
            Saving campaign edits sends supported GrowFund changes for review.
            Current status:{" "}
            <strong className="font-bold capitalize">
              {campaignStatus || "unknown"}
            </strong>
            .
          </span>
        </div>

        {section === "basics" && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
            <CardBox className="rounded-2xl border border-border bg-card text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)]">
              <div className="space-y-5">
                <Field
                  label="Title"
                  value={form.title}
                  onChange={(value: string) => set("title", value)}
                  error={fieldErrors.title}
                />

                <TextArea
                  label="Description"
                  value={form.description}
                  onChange={(value: string) => set("description", value)}
                  error={fieldErrors.description}
                  rows={5}
                />

                <div>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-heading">
                      Story
                    </span>

                    <label
                      className={`inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground transition-colors dark:bg-dark/45 ${
                        uploadingImages
                          ? "cursor-not-allowed opacity-60"
                          : "cursor-pointer hover:border-primary/40 hover:bg-lightprimary hover:text-link"
                      }`}
                    >
                      <Icon
                        icon="solar:gallery-add-linear"
                        height={16}
                        className="shrink-0"
                      />
                      <span>
                        {uploadingImages && imageUploadProgress !== null
                          ? `Uploading (${imageUploadProgress}%)`
                          : "Add media"}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        disabled={uploadingImages}
                        onChange={(event) => {
                          void uploadMedia(event.target.files, "images");
                          event.target.value = "";
                        }}
                      />
                    </label>
                  </div>

                  <textarea
                    rows={12}
                    value={form.story}
                    onChange={(event) => set("story", event.target.value)}
                    className={`w-full rounded-lg border bg-card px-3 py-2.5 text-base text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 sm:text-sm dark:bg-dark/45 ${
                      fieldErrors.story ? "border-error" : "border-border"
                    }`}
                  />

                  {fieldErrors.story && (
                    <span className="mt-1 block text-xs font-medium text-badge-error-text">
                      {fieldErrors.story}
                    </span>
                  )}
                </div>

                <div className="border-t border-border pt-5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-heading">
                        Campaign Images
                      </div>
                      <div className="text-xs text-muted-foreground">
                        The first image is used as the campaign cover.
                      </div>
                    </div>

                    <label
                      className={`inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-2 text-sm font-semibold text-foreground transition-colors dark:bg-dark/45 ${
                        uploadingImages
                          ? "cursor-not-allowed opacity-60"
                          : "cursor-pointer hover:border-primary/40 hover:bg-lightprimary hover:text-link"
                      }`}
                    >
                      <Icon
                        icon="solar:upload-minimalistic-linear"
                        height={17}
                        className="shrink-0"
                      />
                      <span>
                        {uploadingImages
                          ? imageUploadProgress !== null &&
                            imageUploadProgress < 100
                            ? `Uploading… ${imageUploadProgress}%`
                            : "Processing…"
                          : "Upload images"}
                      </span>
                      <input
                        type="file"
                        multiple
                        accept="image/*"
                        className="hidden"
                        disabled={uploadingImages}
                        onChange={(event) => {
                          void uploadMedia(event.target.files, "images");
                          event.target.value = "";
                        }}
                      />
                    </label>
                  </div>

                  {uploadingImages && imageUploadProgress !== null && (
                    <UploadProgressBar
                      progress={imageUploadProgress}
                      label={
                        optimizingImages
                          ? "Optimizing images"
                          : "Uploading images"
                      }
                    />
                  )}

                  {fieldErrors.images && (
                    <span className="mt-2 block text-xs font-medium text-badge-error-text">
                      {fieldErrors.images}
                    </span>
                  )}

                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {images.map((image: any, index: number) => {
                      const url = imageUrl(image);

                      return (
                        <div
                          key={String(image?.id ?? index)}
                          className="relative overflow-hidden rounded-xl border border-border bg-surface-subtle dark:bg-dark/50"
                        >
                          {url ? (
                            <img
                              src={url}
                              alt=""
                              className="aspect-square w-full object-cover"
                            />
                          ) : (
                            <div className="flex aspect-square items-center justify-center text-muted-foreground">
                              <Icon
                                icon="solar:gallery-wide-line-duotone"
                                height={26}
                              />
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setImages((current) =>
                                current.filter(
                                  (_, imageIndex) => imageIndex !== index
                                )
                              )
                            }
                            className="absolute right-2 top-2 rounded-md bg-dark/80 px-2 py-1 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                          >
                            Remove
                          </button>

                          {index === 0 && (
                            <span className="absolute bottom-2 right-2 rounded-md bg-primary px-2 py-1 text-xs font-semibold text-white">
                              Featured
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </CardBox>

            <div className="space-y-5">
              {campaignStatus.trim().toLowerCase() === "published" && (
                <CardBox className="rounded-2xl border border-border bg-card text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)]">
                  <div className="mb-4 flex items-center gap-2 text-sm text-muted-foreground">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-badge-success">
                      <span className="h-2 w-2 rounded-full bg-dot-success" />
                    </span>

                    <span className="font-medium text-foreground">
                      {isEnded
                        ? "Campaign has ended"
                        : isPaused
                          ? "Campaign is paused"
                          : isHidden
                            ? "Campaign is hidden"
                            : "Actively receiving donations"}
                    </span>
                  </div>

                  <div className="mb-2 text-sm font-semibold text-heading">
                    Take an Action
                  </div>

                  <select
                    value={selectedAction}
                    onChange={(event) => setSelectedAction(event.target.value)}
                    disabled={actionBusy}
                    className="w-full rounded-lg border border-border bg-card px-3 py-2.5 text-base text-foreground outline-none transition-colors focus:border-primary disabled:opacity-60 sm:text-sm dark:bg-dark/45"
                  >
                    <option value="" className="bg-popover text-popover-foreground">
                      Select an Action
                    </option>
                    {isPaused ? (
                      <option value="resume" className="bg-popover text-popover-foreground">
                        Resume Campaign
                      </option>
                    ) : (
                      <option value="pause" className="bg-popover text-popover-foreground">
                        Pause Campaign
                      </option>
                    )}
                    {!isEnded && (
                      <option value="ended" className="bg-popover text-popover-foreground">
                        End Campaign
                      </option>
                    )}
                    {isHidden ? (
                      <option value="visible" className="bg-popover text-popover-foreground">
                        Show Campaign
                      </option>
                    ) : (
                      <option value="hidden" className="bg-popover text-popover-foreground">
                        Hide Campaign
                      </option>
                    )}
                    <option value="delete" className="bg-popover text-popover-foreground">
                      Delete Campaign
                    </option>
                  </select>

                  <Button
                    type="button"
                    className="mt-4 w-full bg-primary font-semibold text-white hover:bg-primary-hover"
                    disabled={!selectedAction || actionBusy}
                    onClick={() => void applyCampaignAction()}
                  >
                    {actionBusy ? "Updating…" : "Update"}
                  </Button>
                </CardBox>
              )}

              <CardBox className="rounded-2xl border border-border bg-card text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)]">
                <div>
                  <div className="mb-1 font-semibold text-heading">Video</div>
                  <div className="text-xs text-muted-foreground">
                    Upload a campaign video or add a video/YouTube URL.
                  </div>

                  {video?.url && (
                    <video
                      controls
                      src={video.url}
                      className="mt-3 aspect-video w-full rounded-xl border border-border bg-dark"
                    />
                  )}

                  <label
                    className={`mt-3 flex items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 py-2.5 text-center text-sm font-semibold text-foreground transition-colors dark:bg-dark/45 ${
                      uploadingVideo
                        ? "cursor-not-allowed opacity-60"
                        : "cursor-pointer hover:border-primary/40 hover:bg-lightprimary hover:text-link"
                    }`}
                  >
                    <Icon
                      icon="solar:videocamera-record-line-duotone"
                      height={18}
                      className="shrink-0"
                    />
                    <span>
                      {uploadingVideo
                        ? videoUploadProgress !== null &&
                          videoUploadProgress < 100
                          ? `Uploading video… ${videoUploadProgress}%`
                          : "Processing video…"
                        : video
                          ? "Replace video"
                          : "Upload video"}
                    </span>
                    <input
                      type="file"
                      accept="video/*"
                      className="hidden"
                      disabled={uploadingVideo}
                      onChange={(event) => {
                        void uploadMedia(event.target.files, "video");
                        event.target.value = "";
                      }}
                    />
                  </label>

                  {uploadingVideo && videoUploadProgress !== null && (
                    <UploadProgressBar
                      progress={videoUploadProgress}
                      label="Uploading video"
                    />
                  )}

                  {fieldErrors.video && (
                    <span className="mt-2 block text-xs font-medium text-badge-error-text">
                      {fieldErrors.video}
                    </span>
                  )}

                  {video && !uploadingVideo && (
                    <button
                      type="button"
                      onClick={() => {
                        if (video?.url && videoUrl === video.url) {
                          setVideoUrl("");
                        }
                        setVideo(null);
                      }}
                      className="mt-2 text-xs font-semibold text-badge-error-text hover:underline"
                    >
                      Remove uploaded video
                    </button>
                  )}

                  <div className="my-4 flex items-center gap-3">
                    <div className="h-px flex-1 bg-border" />
                    <span className="text-xs font-medium text-muted-foreground">
                      OR
                    </span>
                    <div className="h-px flex-1 bg-border" />
                  </div>

                  <Field
                    label="Add from URL"
                    type="url"
                    placeholder="https://youtube.com/watch?v=..."
                    value={videoUrl}
                    onChange={(value: string) => {
                      setVideoUrl(value);
                      if (value.trim()) {
                        setVideo(null);
                      }
                    }}
                  />
                </div>

                <div className="my-5 border-t border-border" />

                <label className="flex cursor-pointer items-center justify-between gap-4">
                  <span>
                    <span className="block text-sm font-semibold text-heading">
                      Feature this campaign
                    </span>
                    <span className="text-xs text-muted-foreground">
                      Appears prominently on lists &amp; pages.
                    </span>
                  </span>

                  <input
                    type="checkbox"
                    checked={form.is_featured === "true"}
                    onChange={(event) =>
                      set("is_featured", String(event.target.checked))
                    }
                    className="h-5 w-5 accent-primary"
                  />
                </label>

                <div className="mt-5">
                  <SelectField
                    label="Category"
                    value={form.category}
                    onChange={(value: string) => {
                      set("category", value);
                      set("sub_category", "");
                    }}
                    error={fieldErrors.category}
                  >
                    <option value="" className="bg-popover text-popover-foreground">
                      Select category
                    </option>
                    {parents.map((category) => (
                      <option
                        key={category.id}
                        value={category.id}
                        className="bg-popover text-popover-foreground"
                      >
                        {category.name}
                      </option>
                    ))}
                  </SelectField>
                </div>

                <div className="mt-4">
                  <SelectField
                    label="Sub-Category"
                    value={form.sub_category}
                    onChange={(value: string) => set("sub_category", value)}
                    disabled={!form.category || !children.length}
                  >
                    <option value="" className="bg-popover text-popover-foreground">
                      No sub-category
                    </option>
                    {children.map((category) => (
                      <option
                        key={category.id}
                        value={category.id}
                        className="bg-popover text-popover-foreground"
                      >
                        {category.name}
                      </option>
                    ))}
                  </SelectField>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field
                    label="Launch Date"
                    type="date"
                    value={form.start_date}
                    onChange={(value: string) => set("start_date", value)}
                  />

                  <Field
                    label="End Date"
                    type="date"
                    min={form.start_date || undefined}
                    value={form.end_date}
                    onChange={(value: string) => set("end_date", value)}
                    error={fieldErrors.end_date}
                  />
                </div>

                <div className="mt-4">
                  <LocationCombobox
                    label="Location"
                    value={form.location}
                    options={locations}
                    onChange={(value: string) => set("location", value)}
                    error={fieldErrors.location}
                  />
                </div>

                <div className="mt-5 border-t border-border pt-5">
                  <div className="mb-2 text-sm font-semibold text-heading">
                    Fundraiser
                  </div>

                  {fundraiser ? (
                    <div className="flex items-center gap-3 rounded-xl border border-border bg-surface-subtle p-3 dark:bg-dark/45">
                      {fundraiser.image ? (
                        <img
                          src={fundraiser.image}
                          alt=""
                          className="h-10 w-10 shrink-0 rounded-full border border-border object-cover"
                        />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-badge-primary text-badge-primary-text">
                          <Icon icon="solar:user-circle-linear" height={20} />
                        </div>
                      )}

                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-heading">
                          {fundraiser.name || `Fundraiser #${fundraiser.id}`}
                        </div>
                        {fundraiser.email && (
                          <div className="truncate text-xs text-muted-foreground">
                            {fundraiser.email}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-border bg-surface-subtle p-3 text-sm text-muted-foreground dark:bg-dark/45">
                      Assigned to the campaign fundraiser.
                    </div>
                  )}

                  <div className="mt-2 text-xs text-muted-foreground">
                    Fundraisers cannot reassign campaign ownership.
                  </div>
                </div>

                <div className="mt-5 border-t border-border pt-5">
                  <div className="mb-2 text-sm font-semibold text-heading">
                    Collaborators
                  </div>

                  <input
                    value={collaboratorSearch}
                    onChange={(event) =>
                      setCollaboratorSearch(event.target.value)
                    }
                    placeholder="Search collaborators…"
                    className="w-full rounded-lg border border-border bg-card px-3 py-2.5 text-base text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 sm:text-sm dark:bg-dark/45"
                  />

                  {collaboratorSearch.trim() && (
                    <div className="mt-2 max-h-52 overflow-y-auto rounded-xl border border-border bg-popover text-popover-foreground shadow-[0_8px_20px_var(--color-shadow-light)]">
                      {collaboratorOptions
                        .filter((person) => {
                          const query = collaboratorSearch.trim().toLowerCase();
                          if (!query) return false;
                          if (
                            selectedCollaborators.some(
                              (selected) => selected.id === person.id
                            )
                          ) {
                            return false;
                          }
                          return `${person.name} ${person.email}`
                            .toLowerCase()
                            .includes(query);
                        })
                        .slice(0, 10)
                        .map((person) => (
                          <button
                            key={person.id}
                            type="button"
                            onClick={() => {
                              setSelectedCollaborators((current) => [
                                ...current,
                                person,
                              ]);
                              setCollaboratorSearch("");
                            }}
                            className="flex w-full items-center gap-3 border-b border-border px-3 py-2.5 text-left transition-colors last:border-b-0 hover:bg-surface-subtle dark:hover:bg-dark/60"
                          >
                            <Icon
                              icon="solar:user-plus-linear"
                              className="shrink-0 text-link"
                              height={18}
                            />
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium text-heading">
                                {person.name || `User #${person.id}`}
                              </span>
                              {person.email && (
                                <span className="block truncate text-xs text-muted-foreground">
                                  {person.email}
                                </span>
                              )}
                            </span>
                          </button>
                        ))}
                    </div>
                  )}

                  {selectedCollaborators.length > 0 && (
                    <div className="mt-3 space-y-2">
                      {selectedCollaborators.map((person) => (
                        <div
                          key={person.id}
                          className="flex items-center gap-3 rounded-xl border border-border bg-surface-subtle p-3 dark:bg-dark/45"
                        >
                          <Icon
                            icon="solar:user-check-linear"
                            className="shrink-0 text-link"
                            height={18}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-heading">
                              {person.name || `User #${person.id}`}
                            </div>
                            {person.email && (
                              <div className="truncate text-xs text-muted-foreground">
                                {person.email}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            className="text-xs font-semibold text-badge-error-text hover:underline"
                            onClick={() =>
                              setSelectedCollaborators((current) =>
                                current.filter((item) => item.id !== person.id)
                              )
                            }
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm text-foreground">
                    <input
                      type="checkbox"
                      checked={form.show_collaborator_list === "true"}
                      onChange={(event) =>
                        set(
                          "show_collaborator_list",
                          String(event.target.checked)
                        )
                      }
                      className="h-4 w-4 accent-primary"
                    />
                    <span>Show collaborator list on campaign</span>
                  </label>
                </div>
              </CardBox>
            </div>
          </div>
        )}

        {section === "goal" && (
          <CardBox className="mx-auto max-w-3xl rounded-2xl border border-border bg-card text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)]">
            <h3 className="mb-5 text-xl font-bold text-heading">Goal</h3>

            <div className="rounded-xl border border-border p-5">
              <div className="mb-5 flex items-center justify-between">
                <span className="font-semibold text-heading">
                  Campaign Goal
                </span>
                <span className="h-6 w-11 rounded-full bg-primary p-1">
                  <span className="ml-auto block h-4 w-4 rounded-full bg-white" />
                </span>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <SelectField
                  label="Goal Type"
                  value="raised-amount"
                  onChange={() => {}}
                >
                  <option
                    value="raised-amount"
                    className="bg-popover text-popover-foreground"
                  >
                    Raised Amount
                  </option>
                </SelectField>

                <Field
                  label="Target Goal"
                  type="number"
                  min="1"
                  step="0.01"
                  value={form.goal_amount}
                  onChange={(v: string) => {
                    set("goal_amount", v);
                    set("max_donation_amount", v);
                  }}
                  error={fieldErrors.goal_amount}
                />
              </div>

              <div className="mt-5">
                <div className="mb-2 text-sm font-semibold text-heading">
                  When donation reaches the goal
                </div>
                <div className="flex flex-wrap gap-6 text-sm text-foreground">
                  <label className="inline-flex cursor-pointer items-center gap-2">
                    <input
                      type="radio"
                      checked={form.reaching_action === "close"}
                      onChange={() => set("reaching_action", "close")}
                      className="accent-primary"
                    />
                    <span>Auto close campaign</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2">
                    <input
                      type="radio"
                      checked={form.reaching_action === "continue"}
                      onChange={() => set("reaching_action", "continue")}
                      className="accent-primary"
                    />
                    <span>Keep receiving donations</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Editable Suggested Options */}
            <div className="mt-5 rounded-xl border border-border p-5">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h4 className="font-semibold text-heading">
                    Suggested Options
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Click any suggested amount to open and edit it, or add a new
                    preset amount.
                  </p>
                </div>
              </div>

              <div className="mb-4 flex flex-wrap gap-6 text-sm text-foreground">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    checked={form.suggested_option_type === "amount-only"}
                    onChange={() =>
                      set("suggested_option_type", "amount-only")
                    }
                    className="accent-primary"
                  />
                  <span>Amount Only</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    checked={
                      form.suggested_option_type === "amount-description"
                    }
                    onChange={() =>
                      set("suggested_option_type", "amount-description")
                    }
                    className="accent-primary"
                  />
                  <span>Amount &amp; Description</span>
                </label>
              </div>

              <div className="space-y-3">
                {suggestedOptions.map((option, index) => {
                  const isOpen = editingSuggestedIndex === index;
                  const parsedNum = Number(option.amount);
                  const hasValidNum =
                    option.amount.trim() !== "" &&
                    Number.isFinite(parsedNum) &&
                    parsedNum > 0;

                  return (
                    <div
                      key={index}
                      className={`rounded-xl border transition-colors ${
                        isOpen
                          ? "border-primary bg-lightprimary/40"
                          : "border-border hover:border-primary/40"
                      }`}
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() =>
                          setEditingSuggestedIndex((curr) =>
                            curr === index ? null : index
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setEditingSuggestedIndex((curr) =>
                              curr === index ? null : index
                            );
                          }
                        }}
                        className="flex cursor-pointer items-center gap-3 px-4 py-3.5"
                      >
                        <Icon
                          icon="solar:hamburger-menu-linear"
                          className="shrink-0 text-muted-foreground"
                        />

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`font-semibold tabular-nums ${
                                hasValidNum
                                  ? "text-heading"
                                  : "text-muted-foreground italic"
                              }`}
                            >
                              {hasValidNum
                                ? `$${parsedNum.toFixed(2)}`
                                : "Enter amount…"}
                            </span>

                            {option.is_default && (
                              <span className="rounded-full bg-badge-success px-2.5 py-0.5 text-[11px] font-semibold text-badge-success-text">
                                Default
                              </span>
                            )}
                          </div>

                          {form.suggested_option_type ===
                            "amount-description" &&
                            option.description.trim() && (
                              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                {option.description}
                              </p>
                            )}
                        </div>

                        <div
                          className="flex items-center gap-3"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setEditingSuggestedIndex((curr) =>
                                curr === index ? null : index
                              )
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold text-link hover:underline"
                          >
                            <Icon
                              icon={
                                isOpen
                                  ? "solar:alt-arrow-up-linear"
                                  : "solar:pen-new-square-linear"
                              }
                              className="text-sm"
                            />
                            <span>{isOpen ? "Done" : "Edit"}</span>
                          </button>

                          <button
                            type="button"
                            className="text-xs font-semibold text-badge-error-text hover:underline"
                            onClick={() => removeSuggestedOption(index)}
                          >
                            Remove
                          </button>
                        </div>
                      </div>

                      {isOpen && (
                        <div className="space-y-3 border-t border-border px-4 py-4">
                          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                            <label className="block">
                              <span className="mb-1.5 block text-xs font-medium text-heading">
                                Amount (USD)
                              </span>
                              <div className="flex items-center rounded-lg border border-border bg-card px-3 focus-within:border-primary dark:bg-dark/60">
                                <span className="mr-1.5 text-sm font-semibold text-muted-foreground">
                                  $
                                </span>
                                <input
                                  type="number"
                                  min="1"
                                  step="0.01"
                                  autoFocus
                                  placeholder="e.g. 25"
                                  value={option.amount}
                                  onChange={(e) =>
                                    updateSuggestedOption(index, {
                                      amount: e.target.value,
                                    })
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      setEditingSuggestedIndex(null);
                                    }
                                  }}
                                  className="w-full bg-transparent py-2 text-base font-medium text-foreground outline-none sm:text-sm"
                                />
                              </div>
                            </label>

                            <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-xs font-medium text-foreground dark:bg-dark/60">
                              <input
                                type="radio"
                                name="default_suggested_option"
                                checked={option.is_default}
                                onChange={() =>
                                  updateSuggestedOption(index, {
                                    is_default: true,
                                  })
                                }
                                className="accent-primary"
                              />
                              <span>Set as default suggested</span>
                            </label>
                          </div>

                          {form.suggested_option_type ===
                            "amount-description" && (
                            <label className="block">
                              <span className="mb-1.5 block text-xs font-medium text-heading">
                                Description (optional)
                              </span>
                              <input
                                type="text"
                                placeholder="e.g. Provides clean water for one family"
                                value={option.description}
                                onChange={(e) =>
                                  updateSuggestedOption(index, {
                                    description: e.target.value,
                                  })
                                }
                                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground outline-none focus:border-primary sm:text-sm dark:bg-dark/60"
                              />
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <Button
                type="button"
                variant="outline"
                className="mt-3 w-full border-border bg-card text-foreground hover:bg-surface-subtle hover:text-heading dark:bg-dark/45 dark:hover:bg-dark/75"
                onClick={addSuggestedOption}
              >
                <Icon icon="solar:add-circle-linear" height={17} />
                <span>Add Amount</span>
              </Button>

              {suggestedErrorMsg && (
                <div className="mt-2 text-xs font-medium text-badge-error-text">
                  {suggestedErrorMsg}
                </div>
              )}

              <label className="mt-5 flex cursor-pointer items-center gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={form.allow_custom_donation === "true"}
                  onChange={(e) =>
                    set("allow_custom_donation", String(e.target.checked))
                  }
                  className="h-4 w-4 accent-primary"
                />
                <span>Allow custom donation amount</span>
              </label>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field
                  label="Min Amount"
                  type="number"
                  min="1"
                  step="0.01"
                  value={form.min_donation_amount}
                  onChange={(v: string) => set("min_donation_amount", v)}
                  error={fieldErrors.min_donation_amount}
                />
                <Field
                  label="Max Amount"
                  type="number"
                  min="0.1"
                  step="0.01"
                  value={form.max_donation_amount}
                  onChange={() => {}}
                  readOnly
                  hint="Synced automatically with Target Goal"
                  error={fieldErrors.max_donation_amount}
                />
              </div>
            </div>
          </CardBox>
        )}

        {section === "options" && (
          <div className="mx-auto max-w-3xl space-y-5">
            <CardBox className="rounded-2xl border border-border bg-card text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)]">
              <h3 className="mb-5 text-lg font-bold text-heading">
                Donation Confirmation Message
              </h3>
              <Field
                label="Title"
                value={form.confirmation_title}
                onChange={(v: string) => set("confirmation_title", v)}
                error={fieldErrors.confirmation_title}
              />
              <div className="mt-4">
                <TextArea
                  label="Description"
                  value={form.confirmation_description}
                  onChange={(v: string) => set("confirmation_description", v)}
                  error={fieldErrors.confirmation_description}
                  rows={5}
                />
              </div>
            </CardBox>

            <CardBox className="rounded-2xl border border-border bg-card text-card-foreground shadow-[0_2px_10px_var(--color-shadow-light)]">
              <div className="mb-5">
                <h3 className="text-lg font-bold text-heading">
                  Frequently Asked Questions
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Optional — add common supporter questions or leave empty.
                </p>
              </div>

              {fieldErrors.faqs && (
                <div className="mb-3 text-xs font-medium text-badge-error-text">
                  {fieldErrors.faqs}
                </div>
              )}

              <div className="space-y-3">
                {faqs.map((faq, index) => (
                  <div
                    key={index}
                    className="rounded-xl border border-border bg-surface-subtle/50 p-4 dark:bg-dark/35"
                  >
                    <Field
                      label="Question"
                      value={faq.question}
                      error={fieldErrors[`faqs.${index}.question`]}
                      onChange={(v: string) => {
                        setFaqs((x) =>
                          x.map((f, i) =>
                            i === index ? { ...f, question: v } : f
                          )
                        );
                        clearFieldError(`faqs.${index}.question`);
                        clearFieldError("faqs");
                      }}
                    />
                    <div className="mt-3">
                      <TextArea
                        label="Answer"
                        value={faq.answer}
                        error={fieldErrors[`faqs.${index}.answer`]}
                        onChange={(v: string) => {
                          setFaqs((x) =>
                            x.map((f, i) =>
                              i === index ? { ...f, answer: v } : f
                            )
                          );
                          clearFieldError(`faqs.${index}.answer`);
                          clearFieldError("faqs");
                        }}
                        rows={3}
                      />
                    </div>
                    <button
                      type="button"
                      className="mt-2.5 text-xs font-semibold text-badge-error-text hover:underline"
                      onClick={() => {
                        setFaqs((x) => x.filter((_, i) => i !== index));
                        clearFieldError(`faqs.${index}.question`);
                        clearFieldError(`faqs.${index}.answer`);
                        clearFieldError("faqs");
                      }}
                    >
                      Remove FAQ
                    </button>
                  </div>
                ))}
              </div>

              <Button
                type="button"
                variant="outline"
                className="mt-4 w-full border-border bg-card text-foreground hover:bg-surface-subtle hover:text-heading dark:bg-dark/45 dark:hover:bg-dark/75"
                onClick={() =>
                  setFaqs((x) => [...x, { question: "", answer: "" }])
                }
              >
                <Icon icon="solar:add-circle-linear" height={17} />
                <span>Add FAQ</span>
              </Button>
            </CardBox>
          </div>
        )}
      </div>

      {successModal !== null && (
        <CampaignSaveSuccessModal
          variant={successModal}
          onClose={() => setSuccessModal(null)}
          onPrimaryAction={() => {
            const currentVariant = successModal;
            setSuccessModal(null);
            if (currentVariant === "review" || currentVariant === "published") {
              router.push(`/dashboard/campaigns/${id}/overview`);
            }
          }}
          onSecondaryAction={() => {
            const currentVariant = successModal;
            setSuccessModal(null);
            if (currentVariant === "draft") {
              router.push("/dashboard/campaigns");
            }
          }}
        />
      )}
    </form>
  );
}

function CampaignSaveSuccessModal({
  variant,
  onClose,
  onPrimaryAction,
  onSecondaryAction,
}: {
  variant: SaveSuccessVariant;
  onClose: () => void;
  onPrimaryAction: () => void;
  onSecondaryAction: () => void;
}) {
  const primaryBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusFrame = requestAnimationFrame(() => {
      primaryBtnRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const copy =
    variant === "review"
      ? {
          title: "The campaign is submitted for review",
          description:
            "Thanks for submitting your campaign! You'll be notified when it's approved and live.",
          primaryLabel: "View Overview",
          secondaryLabel: "Stay in Editor",
          pillBarClass: "bg-warning",
          pillDotClass: "bg-primary",
        }
      : variant === "draft"
        ? {
            title: "Your campaign draft is saved",
            description:
              "Your progress has been saved as a draft. You can continue editing anytime and submit for review when ready.",
            primaryLabel: "Continue Editing",
            secondaryLabel: "My Campaigns",
            pillBarClass: "bg-primary",
            pillDotClass: "bg-dot-success",
          }
        : {
            title: "Campaign updated successfully",
            description:
              "Your campaign changes have been saved and published.",
            primaryLabel: "View Overview",
            secondaryLabel: "Stay in Editor",
            pillBarClass: "bg-dot-success",
            pillDotClass: "bg-primary",
          };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="hiilbox-campaign-save-title"
      aria-describedby="hiilbox-campaign-save-desc"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-dark/60 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="relative w-full max-w-[440px] rounded-2xl border border-border bg-popover px-6 pt-10 pb-8 text-center text-popover-foreground shadow-[0_24px_48px_var(--color-shadow-lg)] sm:px-9 sm:pt-11 sm:pb-9"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close notification"
          className="absolute right-4 top-4 flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-border/70 bg-surface-subtle text-muted-foreground transition-colors hover:border-primary/35 hover:bg-lightprimary hover:text-link focus:outline-none focus:ring-2 focus:ring-primary/25 dark:bg-dark/60"
        >
          {MODAL_CLOSE_SVG}
        </button>

        <div className="relative mx-auto mb-6 flex h-24 w-28 items-center justify-center select-none">
          <div
            aria-hidden="true"
            className="absolute h-20 w-20 rounded-full bg-primary-soft dark:bg-lightprimary"
          />
          {MODAL_RAYS_SVG}

          <div className="relative flex h-[76px] w-[64px] -rotate-12 items-center justify-center rounded-xl border border-primary/25 bg-badge-primary shadow-[0_8px_20px_var(--color-shadow-light)]">
            {MODAL_MEGAPHONE_SVG}
          </div>

          <div
            aria-hidden="true"
            className="absolute right-0.5 top-1.5 flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 shadow-[0_6px_16px_var(--color-shadow-light)]"
          >
            <span className={`h-2 w-6 rounded-full ${copy.pillBarClass}`} />
            <span className={`h-2 w-2 rounded-full ${copy.pillDotClass}`} />
          </div>
        </div>

        <h3
          id="hiilbox-campaign-save-title"
          className="text-lg font-bold tracking-tight text-heading sm:text-xl"
        >
          {copy.title}
        </h3>

        <p
          id="hiilbox-campaign-save-desc"
          className="mx-auto mt-2.5 max-w-[34ch] text-sm leading-relaxed text-muted-foreground"
        >
          {copy.description}
        </p>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={onSecondaryAction}
            className="h-10 rounded-xl border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-surface-subtle hover:text-heading dark:bg-dark/45 dark:hover:bg-dark/75"
          >
            {copy.secondaryLabel}
          </Button>

          <Button
            ref={primaryBtnRef}
            type="button"
            onClick={onPrimaryAction}
            className="h-10 rounded-xl bg-primary px-5 text-sm font-semibold text-white shadow-[0_4px_12px_var(--color-shadow-light)] hover:bg-primary-hover"
          >
            {copy.primaryLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

function UploadProgressBar({
  progress,
  label,
}: {
  progress: number;
  label: string;
}) {
  const clamped = Math.min(100, Math.max(0, progress));
  const isProcessing = clamped >= 100;

  return (
    <div className="mt-3 rounded-xl border border-border bg-surface-subtle p-3 dark:bg-dark/50">
      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium text-heading">
          <Icon
            icon="solar:refresh-line-duotone"
            className="h-3.5 w-3.5 animate-spin text-link"
          />
          <span>
            {isProcessing ? "Processing media on server…" : `${label}…`}
          </span>
        </span>
        <span className="font-semibold text-link tabular-nums">{clamped}%</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full border border-border/60 bg-card dark:bg-dark/70">
        <div
          className={`h-full rounded-full bg-primary transition-all duration-150 ${
            isProcessing ? "animate-pulse" : ""
          }`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  error,
  hint,
  className = "",
  type = "text",
  ...inputProps
}: any) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-sm font-medium text-heading">
        {label}
      </span>
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`w-full rounded-lg border bg-card px-3 py-2.5 text-base text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 read-only:bg-surface-subtle read-only:text-muted-foreground sm:text-sm dark:bg-dark/45 dark:read-only:bg-dark/70 ${
          error ? "border-error" : "border-border"
        }`}
        {...inputProps}
      />
      {error ? (
        <span className="mt-1 block text-xs font-medium text-badge-error-text">
          {error}
        </span>
      ) : hint ? (
        <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>
      ) : null}
    </label>
  );
}

function TextArea({
  label,
  value,
  onChange,
  error,
  className = "",
  rows = 5,
}: any) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-sm font-medium text-heading">
        {label}
      </span>
      <textarea
        rows={rows}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`w-full rounded-lg border bg-card px-3 py-2.5 text-base text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 sm:text-sm dark:bg-dark/45 ${
          error ? "border-error" : "border-border"
        }`}
      />
      {error && (
        <span className="mt-1 block text-xs font-medium text-badge-error-text">
          {error}
        </span>
      )}
    </label>
  );
}

function SelectField({
  label,
  value,
  onChange,
  error,
  className = "",
  children,
  disabled = false,
}: any) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-sm font-medium text-heading">
        {label}
      </span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className={`w-full rounded-lg border bg-card px-3 py-2.5 text-base text-foreground outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60 sm:text-sm dark:bg-dark/45 ${
          error ? "border-error" : "border-border"
        }`}
      >
        {children}
      </select>
      {error && (
        <span className="mt-1 block text-xs font-medium text-badge-error-text">
          {error}
        </span>
      )}
    </label>
  );
}

function LocationCombobox({
  label,
  value,
  options,
  onChange,
  error,
  className = "",
  disabled = false,
}: {
  label: string;
  value: string;
  options: LocationOption[];
  onChange: (value: string) => void;
  error?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const splitLocationLabel = (rawLabel: string) => {
    const parts = rawLabel.split(" — ");
    if (parts.length >= 2) {
      return {
        country: parts[0],
        region: parts.slice(1).join(" — "),
      };
    }
    return { country: rawLabel, region: "" };
  };

  const { filtered, totalMatches } = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) {
      const initialSlice = options.slice(0, 80);
      if (
        selectedOption &&
        !initialSlice.some((item) => item.value === selectedOption.value)
      ) {
        return {
          filtered: [selectedOption, ...initialSlice.slice(0, 79)],
          totalMatches: options.length,
        };
      }
      return { filtered: initialSlice, totalMatches: options.length };
    }

    const terms = trimmed.split(/\s+/).filter(Boolean);
    const startsWithMatches: LocationOption[] = [];
    const containsMatches: LocationOption[] = [];

    for (const opt of options) {
      const hayLabel = opt.label.toLowerCase();
      const hayVal = opt.value.toLowerCase();
      const matchesAllTerms = terms.every(
        (term) => hayLabel.includes(term) || hayVal.includes(term)
      );
      if (!matchesAllTerms) continue;

      if (hayLabel.startsWith(trimmed) || hayVal.startsWith(trimmed)) {
        startsWithMatches.push(opt);
      } else {
        containsMatches.push(opt);
      }
    }

    const combined = [...startsWithMatches, ...containsMatches];
    return {
      filtered: combined.slice(0, 80),
      totalMatches: combined.length,
    };
  }, [options, query, selectedOption]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
        setQuery("");
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    }
  }, [open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-loc-idx="${highlightedIndex}"]`
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [highlightedIndex, open]);

  const selectItem = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
    setQuery("");
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setHighlightedIndex((curr) =>
        filtered.length ? (curr + 1) % filtered.length : 0
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setHighlightedIndex((curr) =>
        filtered.length ? (curr - 1 + filtered.length) % filtered.length : 0
      );
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      const target = filtered[highlightedIndex];
      if (target) selectItem(target.value);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
      setQuery("");
    }
  };

  const selectedParts = selectedOption
    ? splitLocationLabel(selectedOption.label)
    : null;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <span className="mb-1.5 block text-sm font-medium text-heading">
        {label}
      </span>

      <div
        role="combobox"
        aria-expanded={open}
        tabIndex={disabled ? -1 : 0}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        onKeyDown={handleKeyDown}
        className={`flex min-h-[42px] w-full items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-left text-sm transition-colors outline-none dark:bg-dark/45 ${
          disabled
            ? "cursor-not-allowed opacity-60"
            : "cursor-pointer focus:border-primary"
        } ${
          error
            ? "border-error"
            : open
              ? "border-primary ring-2 ring-primary/20"
              : "border-border hover:border-primary/50"
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Icon
            icon="solar:map-point-line-duotone"
            className={`h-4 w-4 shrink-0 ${
              selectedOption ? "text-link" : "text-muted-foreground"
            }`}
          />

          {selectedParts ? (
            <span className="truncate text-heading">
              <span className="font-medium">{selectedParts.country}</span>
              {selectedParts.region && (
                <span className="text-muted-foreground">
                  {" "}
                  — {selectedParts.region}
                </span>
              )}
            </span>
          ) : value ? (
            <span className="truncate font-medium text-heading">{value}</span>
          ) : (
            <span className="truncate text-muted-foreground">
              Search country or region…
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {value && !disabled && (
            <button
              type="button"
              aria-label="Clear location"
              onClick={(event) => {
                event.stopPropagation();
                onChange("");
                setQuery("");
              }}
              className="rounded p-0.5 text-muted-foreground hover:bg-surface-subtle hover:text-heading dark:hover:bg-dark/70"
            >
              <Icon icon="solar:close-circle-linear" className="h-4 w-4" />
            </button>
          )}
          <Icon
            icon="solar:alt-arrow-down-linear"
            className={`h-4 w-4 text-muted-foreground transition-transform duration-150 ${
              open ? "rotate-180" : ""
            }`}
          />
        </div>
      </div>

      {open && (
        <div className="absolute left-0 right-0 z-30 mt-1.5 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-[0_12px_28px_var(--color-shadow-md)]">
          <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
            <Icon
              icon="solar:magnifer-linear"
              className="h-4 w-4 shrink-0 text-muted-foreground"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Type country, city, or region…"
              className="w-full bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground sm:text-sm"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  searchInputRef.current?.focus();
                }}
                className="text-xs font-medium text-muted-foreground hover:text-heading"
              >
                Clear
              </button>
            )}
          </div>

          <div
            ref={listRef}
            role="listbox"
            className="max-h-60 overflow-y-auto overscroll-contain p-1.5"
          >
            {filtered.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-muted-foreground">
                No matching locations for &ldquo;{query.trim()}&rdquo;
              </div>
            ) : (
              filtered.map((option, idx) => {
                const isSelected = option.value === value;
                const isHighlighted = idx === highlightedIndex;
                const parts = splitLocationLabel(option.label);
                const countryCode = option.value.split(":")[0] || "";

                return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-loc-idx={idx}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => selectItem(option.value)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                      isSelected
                        ? "bg-badge-primary font-semibold text-badge-primary-text"
                        : isHighlighted
                          ? "bg-surface-subtle text-heading dark:bg-dark/65"
                          : "text-popover-foreground hover:bg-surface-subtle dark:hover:bg-dark/50"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate">
                        <span className="font-medium">{parts.country}</span>
                        {parts.region && (
                          <span
                            className={
                              isSelected
                                ? "text-badge-primary-text/85"
                                : "text-muted-foreground"
                            }
                          >
                            {" "}
                            — {parts.region}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {countryCode && (
                        <span className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground dark:bg-dark/60">
                          {countryCode}
                        </span>
                      )}
                      {isSelected && (
                        <Icon
                          icon="solar:check-circle-bold"
                          className="h-4 w-4 text-badge-primary-text"
                        />
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {totalMatches > filtered.length && (
            <div className="border-t border-border bg-surface-subtle px-3 py-1.5 text-[11px] text-muted-foreground dark:bg-dark/55">
              Showing top {filtered.length} of {totalMatches.toLocaleString()}{" "}
              locations — keep typing to narrow results
            </div>
          )}
        </div>
      )}

      {error && (
        <span className="mt-1 block text-xs font-medium text-badge-error-text">
          {error}
        </span>
      )}
    </div>
  );
}