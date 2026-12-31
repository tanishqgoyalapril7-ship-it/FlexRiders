import s from "./FAQ.module.css";

const faqs = [
  {
    q: "What is Flex Riders?",
    a: "A platform that connects brands with riders and vehicle owners (cycles, bikes, autos and three-wheelers) for local promotional campaigns. Riders find and complete campaigns in the Flex Riders app, brands request campaigns and follow their activity, and our operations team approves and verifies everything in between.",
  },
  {
    q: "How can a brand start a campaign?",
    a: "Send an enquiry from this page, or create a campaign request with a brand account in the Flex Riders app. You set the target area, riders needed, vehicle types, dates and daily hours. Our team sets the rider payout and reviews every request before it's published to riders.",
  },
  {
    q: "How much does a campaign cost?",
    a: "It depends on the area, the number of riders or autos and how long the campaign runs. Send us an enquiry or WhatsApp us, and our team will share a quote for your campaign.",
  },
  {
    q: "How are campaign areas determined?",
    a: "The brand sets a target area. The campaign reaches riders within a radius of that area and riders whose working areas match it. The radius starts small and expands step by step while slots are still open, up to the campaign's maximum. It stops expanding once the campaign is full.",
  },
  {
    q: "Which vehicles are supported?",
    a: "Cycle, bike / two-wheeler, auto and three-wheeler. Each campaign chooses which vehicle types can join.",
  },
  {
    q: "How are campaign activities verified?",
    a: "Riders submit three photos a day (Morning, Evening and Night), each within its time window. Every photo is reviewed; a day counts as complete when all three are approved. A photo that has already been uploaded can't be submitted again.",
  },
  {
    q: "How can I become a rider?",
    a: "Download the Flex Riders app from Google Play and register with your mobile number, vehicle details, documents, a selfie and the areas you work in. Our team reviews your profile, and once you're approved you can join campaigns. You can also leave your details on this page and we'll call you.",
  },
  {
    q: "How do riders get campaigns?",
    a: "The Campaigns tab lists open campaigns under Near You (around your current location), Opening Soon (starting within 48 hours) and My Areas (matching your working areas). Requesting to join holds a slot for you while our team approves the request.",
  },
  {
    q: "How do riders get paid?",
    a: "Each completed day earns the campaign's daily rate. Payouts are sent by the Flex Riders payments team to the rider's UPI ID, and the app shows each payout's status and transaction reference.",
  },
  {
    q: "I spotted a Flex Riders ad. How do I get the offer?",
    a: "Open the Flex Riders app and tap Redeem Offer. Take a photo of the rider or auto with the brand's ad clearly visible, and enter your name and mobile number. Once our team approves the photo, your voucher code appears in the app. Show it at the brand's outlet to get the offer.",
  },
  {
    q: "Do customers need an account or an OTP to redeem an offer?",
    a: "No. Redeem Offer is free and needs only your name and mobile number. There's no sign-up and no OTP. You can follow your request in the app on the same phone: Submitted, Under Review, Voucher Activated or Redeemed.",
  },
  {
    q: "Who decides the offer, and who pays for it?",
    a: "Each brand sets its own offer, such as a discount or a free item, and covers its cost at its own outlet. It's free for you. Flex Riders checks the photo and issues the voucher.",
  },
  {
    q: "How long is a voucher valid, and can I use it more than once?",
    a: "Each voucher can be redeemed once, at that brand's outlet, before the expiry the brand has set for its offer. Brands can also limit how many vouchers one mobile number can get for a campaign.",
  },
  {
    q: "Why was my offer request not approved?",
    a: "Our team approves a request only when the photo clearly shows a Flex Riders rider or auto with that brand's ad, and the brand's offer is still running. If the ad isn't visible or the campaign has no active offer, the request is rejected, and the app shows the status.",
  },
];

export default function FAQ() {
  return (
    <section id="faq" className="section theme-light" aria-labelledby="faq-title">
      <div className={`container ${s.grid}`}>
        <div className={s.head}>
          <p className="eyebrow">FAQ</p>
          <h2 id="faq-title" className="display">
            Questions, answered.
          </h2>
        </div>
        {/* The same questions and answers as structured data, for search engines. */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: faqs.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
            }),
          }}
        />
        <div className={s.list}>
          {faqs.map(({ q, a }) => (
            <details key={q} className={s.item}>
              <summary>
                {q}
                <span className={s.plus} aria-hidden="true" />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
