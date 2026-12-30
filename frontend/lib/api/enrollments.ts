import apiClient from '@/lib/api-client';
import publicApiClient from '@/lib/public-api-client';
import type { AcceptedTermsDto, PublicTermsDto } from './organizationTerms';
import type { LessonDto } from './lessonSeries';
import type { LessonSeriePriceDto } from './lessonSeriePrices';

export interface PublicLessonSeriesDto {
  id: string;
  name: string;
  description: string | null;
  trainerName: string;
  level: number | null;
  price: number;
  startDate: string;
  endDate: string;
  durationMinutes: number;
  tennisClubName: string;
  /** Null = de club verbergt het aantal; maxRegistrations is dan ook null. */
  enrollmentCount: number | null;
  maxRegistrations: number | null;
  isFull: boolean;
  minAge: number;
  maxAge: number;
  minimumAvailableSlots: number;
  /** Hoogste maximum aantal personen per tijdslot dat een deelnemer kan kiezen (1 tot 4). */
  maxGroupSize: number;
  /** De reeks heeft een slot groter dan 4: de hoogste keuze betekent dan "4 of meer" (geen persoonlijke limiet). */
  maxGroupSizeIsOpenEnded: boolean;
  allowSoloEnrollment: boolean;
  allowGroupEnrollment: boolean;
  priceOptions: LessonSeriePriceDto[];
  lessons: LessonDto[];
  /** Voorwaarden van de club waarmee de speler akkoord moet gaan; null = geen. */
  terms?: PublicTermsDto | null;
}

export interface FormFieldDto {
  id: string;
  label: string;
  type: number;
  isRequired: boolean;
  /** 0 = per speler, 1 = één keer voor de hele inschrijving (antwoord hoort bij de leider). */
  scope: number;
  order: number;
  options: string[] | null;
}

export interface EnrollmentFormDto {
  id: string;
  lessonSeriesId: string;
  fields: FormFieldDto[];
}

export interface EnrollmentResponseItem {
  fieldLabel: string;
  value: string;
  /** 0 = antwoord van deze speler, 1 = algemeen antwoord van de inschrijving. */
  scope: number;
}

export interface LessonSeriesEnrollmentDto {
  acceptedTerms?: AcceptedTermsDto | null;
  id: string;
  studentName: string;
  studentEmail: string | null;
  studentPhone: string | null;
  contactEmail: string;
  hasOwnEmail: boolean;
  status: string;
  enrolledAt: string;
  notes: string | null;
  /** yyyy-MM-dd, null voor inschrijvingen van vóór de tariefcategorieën. */
  dateOfBirth: string | null;
  /** 1 = volwassenen, 2 = jeugd, null = onbekend. */
  category: number | null;
  categoryLabel: string | null;
  /** Null = solo-inschrijving; anders de groep waartoe deze inschrijving hoort. */
  enrollmentGroupId: string | null;
  /** True als deze inschrijving de groepsleider is (draagt de gedeelde betaling). */
  isGroupLeader: boolean;
  /** Maximum aantal personen waarmee deze inschrijving (of groep) in één tijdslot wil zitten (1 tot 4). */
  maxGroupSize: number;
  /** Gekozen prijsoptie (null = geen/legacy). */
  selectedPriceOptionId: string | null;
  /** Eigen betaalmethode: "Online" | "Cash", of null zonder eigen betaling. */
  paymentMethod: string | null;
  /** Eigen betaalstatus: "Pending" | "Paid" | ..., of null zonder eigen betaling. */
  paymentStatus: string | null;
  /** Bedrag van de eigen (laatste) betaling; bij een online-groep het groepstotaal. */
  paymentAmount: number | null;
  paidAt: string | null;
  /** Mollie-referentie (tr_...) om de betaling in het Mollie-dashboard terug te vinden. */
  molliePaymentId: string | null;
  /**
   * Heeft een aangeboden lesmoment dat nog op bevestiging van de leerling wacht (solo of
   * via de groep). "Markeer als betaald" bevestigt het dan namens de leerling, ook al
   * bestaat er nog geen betaling.
   */
  isAwaitingConfirmation: boolean;
  formResponses: EnrollmentResponseItem[];
}

export interface UpdateBasicEnrollmentRequest {
  studentName: string;
  contactEmail: string;
  studentEmail?: string | null;
  studentPhone?: string | null;
  dateOfBirth: string;
  /** Nieuw maximum aantal personen per tijdslot; bij een groep voor alle leden (weglaten = ongemoeid). */
  maxGroupSize?: number;
  /** Nieuwe prijsoptie (weglaten = wissen). */
  selectedPriceOptionId?: string | null;
  /** In een groep: false = enkel deze deelnemer, true = alle leden. */
  applyPriceToGroup?: boolean;
}

export interface CreateManualEnrollmentRequest {
  studentName: string;
  contactEmail: string;
  studentEmail?: string | null;
  studentPhone: string;
  dateOfBirth: string;
  responses?: { formFieldId: string; value: string }[];
  /** Maximum aantal personen per tijdslot (1 tot 4); weglaten = 1 (solo). Genegeerd bij een lid van een groep. */
  maxGroupSize?: number;
  selectedPriceOptionId?: string | null;
}

/**
 * Zelfde gate als de backend: de prijsoptie ligt vast zodra een betaling loopt of geslaagd is.
 * De status telt enkel van de bewerkte inschrijving, een betaling van elk groepslid (de leider betaalt).
 * Confirmed alleen vergrendelt niet (handmatige inschrijving).
 */
export function isPriceOptionLocked(
  enrollment: Pick<LessonSeriesEnrollmentDto, "status" | "paymentStatus">,
  groupMembers: Pick<LessonSeriesEnrollmentDto, "paymentStatus">[] = [],
): boolean {
  return (
    enrollment.status === "PendingPayment" ||
    enrollment.status === "Cancelled" ||
    [enrollment, ...groupMembers].some(
      (e) => e.paymentStatus === "Pending" || e.paymentStatus === "Paid",
    )
  );
}

export interface SaveFormFieldRequest {
  id?: string;
  label: string;
  type: number;
  isRequired: boolean;
  scope: number;
  order: number;
  options?: string[];
}

export interface TimeSlotPreferenceRequest {
  weeklyTemplateEntryId: string;
  preference: number; // 1=Available, 2=Preferred, 3=Unavailable
}

export interface GroupMemberRequest {
  studentName: string;
  /** Weglaten of null = communicatie loopt via de groepsleider. */
  studentEmail?: string | null;
  studentPhone?: string;
  /** yyyy-MM-dd — verplicht, bepaalt het tarief (volwassene/jeugd). */
  dateOfBirth: string;
  /** Weglaten = dezelfde prijsoptie als de leider. */
  selectedPriceOptionId?: string;
  responses: { formFieldId: string; value: string }[];
}

export interface SubmitEnrollmentRequest {
  studentName: string;
  studentEmail: string;
  studentPhone: string;
  /** yyyy-MM-dd — verplicht, bepaalt het tarief (volwassene/jeugd). */
  dateOfBirth: string;
  responses: { formFieldId: string; value: string }[];
  timeSlotPreferences?: TimeSlotPreferenceRequest[];
  enrollmentType?: string; // "solo" | "group"
  /** Maximum aantal personen per tijdslot (1 tot 4); weglaten = de eigen groepsgrootte. */
  maxGroupSize?: number;
  selectedPriceOptionId?: string;
  groupMembers?: GroupMemberRequest[];
  acceptedTermsVersionId?: string;
}

export async function getPublicLessonSeries(id: string): Promise<PublicLessonSeriesDto> {
  const { data } = await publicApiClient.get<PublicLessonSeriesDto>(`/public/lessonseries/${id}`);
  return data;
}

export async function getEnrollmentForm(seriesId: string): Promise<EnrollmentFormDto | null> {
  const { data } = await publicApiClient.get<EnrollmentFormDto | null>(`/public/lessonseries/${seriesId}/form`);
  // Een reeks zonder formulier geeft 200 met een lege body: axios levert dan "" i.p.v. null.
  return data || null;
}

export async function saveEnrollmentForm(seriesId: string, fields: SaveFormFieldRequest[]): Promise<string> {
  const { data } = await apiClient.put<string>(`/lessonseries/${seriesId}/form`, { fields });
  return data;
}

export async function submitEnrollment(seriesId: string, request: SubmitEnrollmentRequest): Promise<string> {
  const { data } = await publicApiClient.post<string>(`/public/lessonseries/${seriesId}/enroll`, request);
  return data;
}

export async function createManualEnrollment(
  seriesId: string,
  request: CreateManualEnrollmentRequest,
): Promise<string> {
  const { data } = await apiClient.post<string>(
    `/lessonseries/${seriesId}/enrollments/manual`,
    request,
  );
  return data;
}
/** Voegt een lid toe aan een bestaande groep (erft status + prijsoptie van de groep). */
export async function addGroupMember(
  seriesId: string,
  groupId: string,
  request: CreateManualEnrollmentRequest,
): Promise<string> {
  const { data } = await apiClient.post<string>(
    `/lessonseries/${seriesId}/enrollment-groups/${groupId}/members`,
    request,
  );
  return data;
}

export async function getLessonSeriesEnrollments(seriesId: string): Promise<LessonSeriesEnrollmentDto[]> {
  const { data } = await apiClient.get<LessonSeriesEnrollmentDto[]>(`/lessonseries/${seriesId}/enrollments`);
  return data;
}

/** Tijdslot-voorkeur: 1 = Beschikbaar, 2 = Voorkeur, 3 = Niet beschikbaar. */
export interface EnrollmentTimeSlotPreferenceDto {
  weeklyTemplateEntryId: string;
  preference: number;
}

export interface EnrollmentWithPreferencesDto {
  id: string;
  studentName: string;
  studentEmail: string | null;
  status: string;
  maxGroupSize: number;
  enrollmentGroupId: string | null;
  groupName: string | null;
  isGroupLeader: boolean;
  preferences: EnrollmentTimeSlotPreferenceDto[];
}

/** Inschrijvingen mét hun tijdslot-voorkeuren (admin) — voor de detail-weergave. */
export async function getEnrollmentsWithPreferences(
  seriesId: string,
): Promise<EnrollmentWithPreferencesDto[]> {
  const { data } = await apiClient.get<EnrollmentWithPreferencesDto[]>(
    `/lessonseries/${seriesId}/enrollments/planning`,
  );
  return data;
}

export async function updateBasicEnrollment(
  seriesId: string,
  enrollmentId: string,
  request: UpdateBasicEnrollmentRequest,
): Promise<LessonSeriesEnrollmentDto> {
  const { data } = await apiClient.put<LessonSeriesEnrollmentDto>(
    `/lessonseries/${seriesId}/enrollments/${enrollmentId}`,
    request,
  );
  return data;
}

/**
 * Annuleert een inschrijving. De backend doet een soft-cancel: de status wordt
 * "Cancelled" en de plaats komt vrij, maar formulierantwoorden en planning-historiek
 * blijven bewaard.
 */
export async function cancelEnrollment(seriesId: string, enrollmentId: string): Promise<void> {
  await apiClient.delete(`/lessonseries/${seriesId}/enrollments/${enrollmentId}`);
}

/** Annuleert een volledige groep in één atomaire backend-transactie (alles-of-niets). */
export async function cancelEnrollmentGroup(seriesId: string, groupId: string): Promise<void> {
  await apiClient.delete(`/lessonseries/${seriesId}/enrollment-groups/${groupId}`);
}

/**
 * Haalt één lid uit een groep. Standaard blijft het lid bestaan als losse inschrijving;
 * met `cancel=true` wordt de inschrijving ook geannuleerd.
 */
export async function removeGroupMember(
  seriesId: string,
  groupId: string,
  enrollmentId: string,
  cancel = false,
): Promise<void> {
  const query = cancel ? "?cancel=true" : "";
  await apiClient.delete(
    `/lessonseries/${seriesId}/enrollment-groups/${groupId}/members/${enrollmentId}${query}`,
  );
}

/**
 * Markeert enkel deze inschrijving (lid of solo) als betaald: bevestigt de
 * inschrijving en verstuurt de bevestigingsmail.
 */
export async function markEnrollmentCashPaid(enrollmentId: string): Promise<void> {
  await apiClient.post(`/enrollments/${enrollmentId}/mark-cash-paid`);
}

/**
 * Markeert de hele groep (of solo) van deze inschrijving als betaald in één keer:
 * alle openstaande betalingen van de leden op betaald en iedereen bevestigd.
 */
export async function markGroupCashPaid(enrollmentId: string): Promise<void> {
  await apiClient.post(`/enrollments/${enrollmentId}/mark-group-cash-paid`);
}
