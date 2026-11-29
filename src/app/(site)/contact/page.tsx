import { site } from "@/lib/site";
export const metadata = { title: "Contact" };
export default function Contact() {
  return (
    <main className="prose">
      <h1>Contact us</h1>
      {site.contactEmail ? <p>Write to <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>. Include your withdrawal reference, for example PB-7K3M9QX2TD.</p> : <p>Contact details are not set up for this prototype yet.</p>}
      <p>Never send anyone your wallet&apos;s secret key. We will not ask for it.</p>
    </main>
  );
}
