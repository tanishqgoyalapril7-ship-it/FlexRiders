import Footer from "@/components/Footer";
import MobileActionBar from "@/components/MobileActionBar";
import Navbar from "@/components/Navbar";
import Hero from "@/sections/Hero";
import Snapshot from "@/sections/Snapshot";
import HowItWorks from "@/sections/HowItWorks";
import CampaignDay from "@/sections/CampaignDay";
import RiderApp from "@/sections/RiderApp";
import ForBrands from "@/sections/ForBrands";
import ForCustomers from "@/sections/ForCustomers";
import Trust from "@/sections/Trust";
import Proof from "@/sections/Proof";
import AboutUs from "@/sections/AboutUs";
import FAQ from "@/sections/FAQ";
import FinalCTA from "@/sections/FinalCTA";

export default function Home() {
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Navbar />
      <main id="main">
        <Hero />
        <Snapshot />
        <ForBrands />
        <HowItWorks />
        <CampaignDay />
        <RiderApp />
        <ForCustomers />
        <Trust />
        <Proof />
        <AboutUs />
        <FAQ />
        <FinalCTA />
      </main>
      <Footer />
      <MobileActionBar />
    </>
  );
}
