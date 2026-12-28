"use client";

import React, { FormEvent, useState } from "react";
import { Icon } from "@iconify/react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

import CardBox from "../../shared/CardBox";
import Link from "next/link";

const ContactForm = () => {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [enquiry, setEnquiry] = useState("general");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState(""); // Honeypot

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setError("");
    setSuccessMessage("");

    if (!firstName.trim() || !lastName.trim()) {
      setError("Please enter your first and last name.");
      return;
    }
    if (!phone.trim()) {
      setError("Please enter your phone number.");
      return;
    }
    if (!email.trim()) {
      setError("Please enter your email address.");
      return;
    }
    if (!message.trim()) {
      setError("Please enter a message before sending.");
      return;
    }

    setSubmitting(true);

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          phone: phone.trim(),
          email: email.trim(),
          enquiry,
          message: message.trim(),
          website,
        }),
      });

      const result = (await response.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
      } | null;

      if (!response.ok || !result?.success) {
        throw new Error(
          result?.message ||
            "Unable to send your message right now. Please try again."
        );
      }

      setSuccessMessage(
        result.message ||
          "Thank you for reaching out! Our team will get back to you shortly."
      );
      setFirstName("");
      setLastName("");
      setPhone("");
      setEmail("");
      setEnquiry("general");
      setMessage("");
      setWebsite("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to send your message right now."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="container-1218 mx-auto mt-30">
      <div className="grid grid-cols-12 lg:gap-7 gap-6">
        <div className="lg:col-span-4 col-span-12">
          <div className="overflow-hidden rounded-xl bg-primary relative p-7 after:pointer-events-none after:absolute after:content-[''] after:bg-[url('/images/front-pages/background/contact-icon.png')] after:bg-no-repeat after:bg-right-top after:top-0 after:right-0 after:w-[325px] after:h-[325px]">
            <h2 className="text-lg font-bold text-white pb-4">
              Reach Out Today
            </h2>
            <p className="text-base text-white leading-7">
              We are ready to assist donors, fundraisers, and partners across
              Somalia, Somaliland, Ethiopia, and the global diaspora.
            </p>

            <Separator className="my-5 bg-white/10" />

            <address className="not-italic">
              <h3 className="text-lg font-bold text-white pb-4">
                Let&apos;s Talk
              </h3>
              <p className="relative z-10 text-base text-white leading-7">
                <a href="tel:+252614448509" className="hover:underline">
                  +252 61 4448509
                </a>
                <br />
                <a href="tel:+252624448509" className="hover:underline">
                  +252 62 4448509
                </a>
                <br />
                <a href="tel:+252634407015" className="hover:underline">
                  +252 63 4407015
                </a>
              </p>

              <Separator className="my-5 bg-white/10" />

              <h3 className="text-lg font-bold text-white pb-4">
                Email Support
              </h3>
              <p className="relative z-10 text-base text-white leading-7">
                <a
                  href="mailto:support@hiilbox.com"
                  className="hover:underline"
                >
                  support@hiilbox.com
                </a>
                <br />
                <a href="mailto:info@hiilbox.com" className="hover:underline">
                  info@hiilbox.com
                </a>
              </p>
            </address>
          </div>
        </div>

        <div className="lg:col-span-8 col-span-12">
          <CardBox>
            <h2 className="sr-only">Send a Message to Hiilbox Support</h2>
            <form onSubmit={handleSubmit} noValidate>
              {/* Hidden Honeypot Anti-Spam Input */}
              <input
                type="text"
                name="website"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                className="sr-only"
              />

              <div className="grid grid-cols-12 lg:gap-7 gap-6">
                <div className="lg:col-span-6 col-span-12">
                  <div className="mb-2 block">
                    <Label htmlFor="nm">First Name *</Label>
                  </div>
                  <Input
                    id="nm"
                    name="firstName"
                    type="text"
                    autoComplete="given-name"
                    placeholder="Name"
                    required
                    disabled={submitting}
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    style={{ fontSize: "16px" }}
                    className="form-control"
                  />
                </div>

                <div className="lg:col-span-6 col-span-12">
                  <div className="mb-2 block">
                    <Label htmlFor="lnm">Last Name *</Label>
                  </div>
                  <Input
                    id="lnm"
                    name="lastName"
                    type="text"
                    autoComplete="family-name"
                    placeholder="Last Name"
                    required
                    disabled={submitting}
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    style={{ fontSize: "16px" }}
                    className="form-control"
                  />
                </div>

                <div className="lg:col-span-6 col-span-12">
                  <div className="mb-2 block">
                    <Label htmlFor="ph">Phone Number *</Label>
                  </div>
                  <Input
                    id="ph"
                    name="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="+252 xx xxx xxxx"
                    required
                    disabled={submitting}
                    value={phone}
                    onChange={(e) =>
                      setPhone(e.target.value.replace(/[^0-9+()\-\s]/g, ""))
                    }
                    style={{ fontSize: "16px" }}
                    className="form-control"
                  />
                </div>

                <div className="lg:col-span-6 col-span-12">
                  <div className="mb-2 block">
                    <Label htmlFor="em">Email *</Label>
                  </div>
                  <Input
                    id="em"
                    name="email"
                    type="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    placeholder="Email address"
                    required
                    disabled={submitting}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    style={{ fontSize: "16px" }}
                    className="form-control"
                  />
                </div>

                <div className="col-span-12">
                  <div className="mb-2 block">
                    <Label htmlFor="inq">Enquire related to *</Label>
                  </div>
                  <Select
                    value={enquiry}
                    onValueChange={setEnquiry}
                    disabled={submitting}
                  >
                    <SelectTrigger id="inq" className="w-full">
                      <SelectValue placeholder="Select an option" />
                    </SelectTrigger>

                    <SelectContent>
                      <SelectItem value="general">General Enquiry</SelectItem>
                      <SelectItem value="fundraiser">
                        Fundraiser &amp; KYC Support
                      </SelectItem>
                      <SelectItem value="donation">
                        Donation &amp; Payment Support
                      </SelectItem>
                      <SelectItem value="partnership">
                        Organization &amp; Partnership
                      </SelectItem>
                      <SelectItem value="other">Other Enquiry</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="col-span-12">
                  <div className="mb-2 block">
                    <Label htmlFor="msg">Message *</Label>
                  </div>
                  <Textarea
                    id="msg"
                    name="message"
                    placeholder="Write your message here..."
                    required
                    disabled={submitting}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    style={{ fontSize: "16px" }}
                    className="form-control-textarera rounded-md"
                    rows={4}
                  />
                </div>

                {error && (
                  <div className="col-span-12">
                    <div
                      role="alert"
                      className="flex items-center gap-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm font-medium text-red-700 dark:text-red-300"
                    >
                      <Icon
                        icon="solar:danger-circle-bold"
                        className="h-5 w-5 shrink-0"
                      />
                      <span>{error}</span>
                    </div>
                  </div>
                )}

                {successMessage && (
                  <div className="col-span-12">
                    <div
                      role="status"
                      className="flex items-center gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/35 px-4 py-3 text-sm font-semibold text-[#018b41] dark:text-[#34D399]"
                    >
                      <Icon
                        icon="solar:check-circle-bold"
                        className="h-5 w-5 shrink-0"
                      />
                      <span>{successMessage}</span>
                    </div>
                  </div>
                )}

                <div className="col-span-12">
                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      disabled={submitting}
                      className="sm:w-auto w-full ms-auto inline-flex items-center justify-center gap-2"
                    >
                      {submitting ? (
                        <>
                          <Icon
                            icon="solar:refresh-circle-linear"
                            className="h-4 w-4 animate-spin"
                          />
                          Sending...
                        </>
                      ) : (
                        "Send Message"
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            </form>
            <p className="mt-5 text-xs text-muted-foreground">
              Looking for quick answers on campaign verification, donations, or
              withdrawals? Visit our{" "}
              <Link
                href="/help"
                className="font-semibold text-primary underline-offset-4 hover:underline"
              >
                Help Center
              </Link>{" "}
              or learn{" "}
              <Link
                href="/how-it-works"
                className="font-semibold text-primary underline-offset-4 hover:underline"
              >
                how Hiilbox works
              </Link>
              .
            </p>
          </CardBox>
        </div>
      </div>
    </div>
  );
};

export default ContactForm;