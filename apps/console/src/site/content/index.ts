import { market as mPhoneAnxiety } from "./markets/phone-anxiety.ts";
import { market as mBusyPeople } from "./markets/busy-people.ts";
import { market as mMedication } from "./markets/medication.ts";
import { market as mRestaurantReservations } from "./markets/restaurant-reservations.ts";
import { market as mAppointments } from "./markets/appointments.ts";
import { market as mCustomerService } from "./markets/customer-service.ts";
import { market as mBills } from "./markets/bills.ts";
import { market as mQuotes } from "./markets/quotes.ts";
import { market as mCaregivers } from "./markets/caregivers.ts";
import { market as mAdhdAutism } from "./markets/adhd-autism.ts";
import { market as mDeafHardOfHearing } from "./markets/deaf-hard-of-hearing.ts";
import { market as mEnglishSecondLanguage } from "./markets/english-second-language.ts";
import { market as mSales } from "./markets/sales.ts";
import { market as mRealEstate } from "./markets/real-estate.ts";
import { market as mRecruiters } from "./markets/recruiters.ts";
import { market as mSmallBusiness } from "./markets/small-business.ts";
import { market as mCloneYourVoice } from "./markets/clone-your-voice.ts";
import { post as pHowToGetOverPhoneCallAnxiety } from "./posts/how-to-get-over-phone-call-anxiety.ts";
import { post as pAiThatMakesPhoneCallsForYou } from "./posts/ai-that-makes-phone-calls-for-you.ts";
import { post as pHowToFindAPharmacyWithYourMedicationInStock } from "./posts/how-to-find-a-pharmacy-with-your-medication-in-stock.ts";
import { post as pCanAiMakeRestaurantReservations } from "./posts/can-ai-make-restaurant-reservations.ts";
import { post as pHowToBookADoctorsAppointmentWithoutCalling } from "./posts/how-to-book-a-doctors-appointment-without-calling.ts";
import { post as pHowToStopWaitingOnHold } from "./posts/how-to-stop-waiting-on-hold.ts";
import { post as pHowToNegotiateAMedicalBillByPhone } from "./posts/how-to-negotiate-a-medical-bill-by-phone.ts";
import { post as pHowToGetQuotesWithoutCallingAround } from "./posts/how-to-get-quotes-without-calling-around.ts";
import { post as pMakingPhoneCallsForAnAgingParent } from "./posts/making-phone-calls-for-an-aging-parent.ts";
import { post as pWhyAdhdMakesPhoneCallsHard } from "./posts/why-adhd-makes-phone-calls-hard.ts";
import { post as pHowDeafPeopleMakePhoneCalls } from "./posts/how-deaf-people-make-phone-calls.ts";
import { post as pMakingPhoneCallsInEnglishAsASecondLanguage } from "./posts/making-phone-calls-in-english-as-a-second-language.ts";
import { post as pIsAiColdCallingLegal } from "./posts/is-ai-cold-calling-legal.ts";
import { post as pAiPhoneCallsForRealEstateAgents } from "./posts/ai-phone-calls-for-real-estate-agents.ts";
import { post as pAiPhoneCallsForRecruiters } from "./posts/ai-phone-calls-for-recruiters.ts";
import { post as pAiPhoneCallsForSmallBusiness } from "./posts/ai-phone-calls-for-small-business.ts";
import { post as pGoogleDuplexAlternative } from "./posts/google-duplex-alternative.ts";
import { post as pCanChatgptMakePhoneCalls } from "./posts/can-chatgpt-make-phone-calls.ts";
import { post as pCanGoogleAiMakeACall } from "./posts/can-google-ai-make-a-call.ts";
import { post as pIsAiCallingIllegal } from "./posts/is-ai-calling-illegal.ts";
import { post as pHowAiVoiceCloningWorks } from "./posts/how-ai-voice-cloning-works.ts";
import type { Market, Post } from "./types.ts";

export const CLONE_SLUG = "clone-your-voice";

export const MARKETS: readonly Market[] = [
  mPhoneAnxiety,
  mBusyPeople,
  mMedication,
  mRestaurantReservations,
  mAppointments,
  mCustomerService,
  mBills,
  mQuotes,
  mCaregivers,
  mAdhdAutism,
  mDeafHardOfHearing,
  mEnglishSecondLanguage,
  mSales,
  mRealEstate,
  mRecruiters,
  mSmallBusiness,
  mCloneYourVoice,
];

export const POSTS: readonly Post[] = [
  pHowToGetOverPhoneCallAnxiety,
  pAiThatMakesPhoneCallsForYou,
  pGoogleDuplexAlternative,
  pCanChatgptMakePhoneCalls,
  pCanGoogleAiMakeACall,
  pIsAiCallingIllegal,
  pHowToFindAPharmacyWithYourMedicationInStock,
  pCanAiMakeRestaurantReservations,
  pHowToBookADoctorsAppointmentWithoutCalling,
  pHowToStopWaitingOnHold,
  pHowToNegotiateAMedicalBillByPhone,
  pHowToGetQuotesWithoutCallingAround,
  pMakingPhoneCallsForAnAgingParent,
  pWhyAdhdMakesPhoneCallsHard,
  pHowDeafPeopleMakePhoneCalls,
  pMakingPhoneCallsInEnglishAsASecondLanguage,
  pIsAiColdCallingLegal,
  pAiPhoneCallsForRealEstateAgents,
  pAiPhoneCallsForRecruiters,
  pAiPhoneCallsForSmallBusiness,
  pHowAiVoiceCloningWorks,
];

const HELD_BACK: ReadonlySet<Market | Post> = new Set([
  mCustomerService,
  mSales,
  mRealEstate,
  mRecruiters,
  mSmallBusiness,
  pAiPhoneCallsForRealEstateAgents,
  pAiPhoneCallsForRecruiters,
  pAiPhoneCallsForSmallBusiness,
]);

export function isHeldBack(page: Market | Post): boolean {
  return HELD_BACK.has(page);
}

export const OFFERED_MARKETS = MARKETS.filter((market) => !isHeldBack(market));
export const OFFERED_POSTS = POSTS.filter((post) => !isHeldBack(post));

export function marketPath(slug: string): string {
  return slug === CLONE_SLUG ? `/${CLONE_SLUG}` : `/for/${slug}`;
}

export function postPath(slug: string): string {
  return `/blog/${slug}`;
}

export function marketAt(pathname: string): Market | undefined {
  return MARKETS.find((market) => marketPath(market.slug) === pathname);
}

export function postAt(pathname: string): Post | undefined {
  return POSTS.find((post) => postPath(post.slug) === pathname);
}
