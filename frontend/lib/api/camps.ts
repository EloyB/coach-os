import apiClient from "@/lib/api-client";
import publicApiClient from "@/lib/public-api-client";
import type { AcceptedTermsDto, PublicTermsDto } from "./organizationTerms";

export interface CampDayTrainerDto {
  trainerId: string;
  trainerName: string;
  startTime: string; // "HH:mm"
  endTime: string;
}

export interface CampDayDto {
  id: string;
  date: string; // "yyyy-MM-dd"
  startTime: string;
  endTime: string;
  trainers: CampDayTrainerDto[];
}

/** Extra tarief naast de hoofdprijs; publiek ter referentie, de beheerder kiest per inschrijving. */
export interface CampPriceDto {
  id: string;
  label: string;
  description: string | null;
  amount: number;
}

export interface SaveCampPriceRequest {
  /** Gevuld = bestaand tarief bijwerken, leeg = nieuw tarief. */
  id?: string;
  label: string;
  description?: string;
  amount: number;
}

export interface CampDto {
  id: string;
  name: string;
  tennisClubId: string;
  tennisClubName: string;
  level: number | null;
  price: number;
  startDate: string;
  endDate: string;
  maxParticipants: number | null;
  participantCount: number;
  dayCount: number;
  isActive: boolean;
  isCancelled: boolean;
}

export interface CampDetailDto {
  id: string;
  name: string;
  description: string | null;
  tennisClubId: string;
  tennisClubName: string;
  level: number | null;
  price: number;
  startDate: string;
  endDate: string;
  registrationDeadline: string;
  maxParticipants: number | null;
  participantCount: number;
  isActive: boolean;
  days: CampDayDto[];
  prices: CampPriceDto[];
  isCancelled: boolean;
  cancellationReason: string | null;
  acceptOnlinePayment: boolean;
  acceptManualPayment: boolean;
  /** False = de publieke inschrijfpagina toont geen aantal, enkel "Volzet". */
  showParticipantCount: boolean;
}

export interface PublicCampDto {
  terms?: PublicTermsDto | null;
  id: string;
  name: string;
  description: string | null;
  level: number | null;
  price: number;
  startDate: string;
  endDate: string;
  registrationDeadline: string;
  tennisClubName: string;
  maxParticipants: number | null;
  /** Null = de club verbergt het aantal; maxParticipants is dan ook null. */
  participantCount: number | null;
  isFull: boolean;
  days: CampDayDto[];
  prices: CampPriceDto[];
  isCancelled: boolean;
}

export interface CreateCampDayTrainerRequest {
  trainerId: string;
  startTime: string;
  endTime: string;
}

export interface CreateCampDayRequest {
  date: string;
  startTime: string;
  endTime: string;
  trainers: CreateCampDayTrainerRequest[];
}

export interface CreateCampRequest {
  name: string;
  description?: string;
  tennisClubId: string;
  level?: number | null;
  price: number;
  startDate: string;
  endDate: string;
  registrationDeadline: string;
  maxParticipants?: number | null;
  days: CreateCampDayRequest[];
  /** Weglaten laat de bestaande prijsopties ongemoeid. */
  prices?: SaveCampPriceRequest[];
  /** Online betalen via Mollie aanbieden; enkel mogelijk als de organisatie met Mollie verbonden is. */
  acceptOnlinePayment: boolean;
  /** Overschrijving/cash aanbieden. Minstens één van de twee is verplicht. */
  acceptManualPayment: boolean;
  /** False = de publieke inschrijfpagina toont geen aantal, enkel "Volzet". */
  showParticipantCount: boolean;
}

export type UpdateCampRequest = CreateCampRequest & { isActive: boolean };

export interface CampFormFieldDto {
  id: string;
  label: string;
  type: number;
  isRequired: boolean;
  order: number;
  options: string[] | null;
}

export interface CampEnrollmentFormDto {
  id: string;
  campId: string;
  fields: CampFormFieldDto[];
}

export interface SaveCampFormFieldRequest {
  id?: string;
  label: string;
  type: number;
  isRequired: boolean;
  order: number;
  options?: string[];
}

export interface CampGroupMemberRequest {
  participantName: string;
  participantEmail: string;
  participantPhone?: string;
  /** yyyy-MM-dd */
  dateOfBirth: string;
  responses: { campFormFieldId: string; value: string }[];
}

export interface SubmitCampEnrollmentRequest {
  participantName: string;
  participantEmail: string;
  participantPhone: string;
  /** yyyy-MM-dd */
  dateOfBirth: string;
  responses: { campFormFieldId: string; value: string }[];
  enrollmentType?: string; // "solo" | "group"
  groupMembers?: CampGroupMemberRequest[];
  acceptedTermsVersionId?: string;
}

export interface SubmitCampEnrollmentResult {
  campEnrollmentId: string;
  requiresPayment: boolean;
}

export interface CampPaymentOptions {
  price: number;
  onlineAvailable: boolean;
  /** Overschrijving/cash wordt door het kamp aangeboden. */
  manualAvailable: boolean;
}

export interface CampEnrollmentDto {
  acceptedTerms?: AcceptedTermsDto | null;
  id: string;
  participantName: string;
  participantEmail: string;
  participantPhone: string | null;
  /** yyyy-MM-dd; oude inschrijvingen hebben er geen. */
  dateOfBirth: string | null;
  status: string;
  enrolledAt: string;
  groupName: string | null;
  enrollmentGroupId: string | null;
  isGroupLeader: boolean;
  paymentMethod: string | null;
  paymentStatus: string | null;
  /** Bedrag van de eigen (laatste) betaling; bij een online-groep het groepstotaal. */
  paymentAmount: number | null;
  paidAt: string | null;
  /** Mollie-referentie (tr_...) om de betaling in het Mollie-dashboard terug te vinden. */
  molliePaymentId: string | null;
  formResponses: { fieldId: string; fieldLabel: string; value: string }[];
  campPriceId: string | null;
  campPriceLabel: string | null;
}

// ── Admin ──
export async function getCamps(): Promise<CampDto[]> {
  const { data } = await apiClient.get<CampDto[]>("/camps");
  return data;
}
export async function getCampById(id: string): Promise<CampDetailDto> {
  const { data } = await apiClient.get<CampDetailDto>(`/camps/${id}`);
  return data;
}
export async function createCamp(request: CreateCampRequest): Promise<string> {
  const { data } = await apiClient.post<string>("/camps", request);
  return data;
}
export async function updateCamp(id: string, request: UpdateCampRequest): Promise<void> {
  await apiClient.put(`/camps/${id}`, request);
}
export async function deleteCamp(id: string): Promise<void> {
  await apiClient.delete(`/camps/${id}`);
}
/** Annuleert het hele kamp; alle deelnemers krijgen een annulatiemail. */
export async function cancelCamp(id: string, reason: string | null): Promise<void> {
  await apiClient.post(`/camps/${id}/cancel`, { reason });
}
export async function getCampForm(campId: string): Promise<CampEnrollmentFormDto | null> {
  const { data } = await publicApiClient.get<CampEnrollmentFormDto | null>(`/public/camps/${campId}/form`);
  // Een kamp zonder formulier geeft 200 met een lege body: axios levert dan "" i.p.v. null.
  return data || null;
}
export async function saveCampForm(campId: string, fields: SaveCampFormFieldRequest[]): Promise<string> {
  const { data } = await apiClient.put<string>(`/camps/${campId}/form`, { fields });
  return data;
}
export async function getCampEnrollments(campId: string): Promise<CampEnrollmentDto[]> {
  const { data } = await apiClient.get<CampEnrollmentDto[]>(`/camps/${campId}/enrollments`);
  return data;
}
export interface CreateManualCampEnrollmentRequest {
  participantName: string;
  participantEmail: string;
  participantPhone: string | null;
  /** yyyy-MM-dd */
  dateOfBirth: string;
  /** true = cash al ontvangen (bevestigd); false = nog te betalen. Enkel relevant voor betaalde kampen. */
  paid: boolean;
  /** Gekozen tarief; null = hoofdprijs. */
  campPriceId?: string | null;
  responses: { campFormFieldId: string; value: string }[];
}
export async function createManualCampEnrollment(
  campId: string,
  request: CreateManualCampEnrollmentRequest
): Promise<string> {
  const { data } = await apiClient.post<string>(
    `/camps/${campId}/enrollments/manual`,
    request
  );
  return data;
}
export interface AddCampGroupMemberRequest {
  participantName: string;
  participantEmail: string;
  participantPhone: string | null;
  /** yyyy-MM-dd */
  dateOfBirth: string;
  /** Gekozen tarief; null = hoofdprijs. */
  campPriceId?: string | null;
  responses: { campFormFieldId: string; value: string }[];
}
export async function addCampGroupMember(
  campId: string,
  groupId: string,
  request: AddCampGroupMemberRequest
): Promise<string> {
  const { data } = await apiClient.post<string>(
    `/camps/${campId}/enrollment-groups/${groupId}/members`,
    request
  );
  return data;
}
export interface UpdateCampEnrollmentRequest {
  participantName: string;
  participantEmail: string;
  participantPhone: string | null;
  /** yyyy-MM-dd */
  dateOfBirth?: string | null;
  /** Gekozen tarief; null = hoofdprijs. */
  campPriceId?: string | null;
  responses: { campFormFieldId: string; value: string }[];
}
export async function updateCampEnrollment(
  campId: string,
  enrollmentId: string,
  request: UpdateCampEnrollmentRequest
): Promise<void> {
  await apiClient.put(`/camps/${campId}/enrollments/${enrollmentId}`, request);
}
export async function cancelCampEnrollment(
  campId: string,
  enrollmentId: string
): Promise<void> {
  await apiClient.delete(`/camps/${campId}/enrollments/${enrollmentId}`);
}
export async function cancelCampEnrollmentGroup(
  campId: string,
  groupId: string
): Promise<void> {
  await apiClient.delete(`/camps/${campId}/enrollment-groups/${groupId}`);
}
export async function exportCamp(campId: string): Promise<Blob> {
  const { data } = await apiClient.get(`/camps/${campId}/export`, {
    responseType: "blob",
  });
  return data;
}
export async function markCampEnrollmentCashPaid(
  campId: string,
  enrollmentId: string
): Promise<void> {
  await apiClient.post(`/camps/${campId}/enrollments/${enrollmentId}/mark-cash-paid`, {});
}

// ── Public ──
export async function getPublicCamp(id: string): Promise<PublicCampDto> {
  const { data } = await publicApiClient.get<PublicCampDto>(`/public/camps/${id}`);
  return data;
}
export async function submitCampEnrollment(
  campId: string, request: SubmitCampEnrollmentRequest
): Promise<SubmitCampEnrollmentResult> {
  const { data } = await publicApiClient.post<SubmitCampEnrollmentResult>(`/public/camps/${campId}/enroll`, request);
  return data;
}
export async function getCampPaymentOptions(campId: string): Promise<CampPaymentOptions> {
  const { data } = await publicApiClient.get<CampPaymentOptions>(`/public/camps/${campId}/payment-options`);
  return data;
}
export async function chooseCampPayment(
  campEnrollmentId: string, method: number
): Promise<{ checkoutUrl: string | null }> {
  const { data } = await publicApiClient.post<{ checkoutUrl: string | null }>(
    `/public/camp-enrollments/${campEnrollmentId}/pay`,
    { method }
  );
  return data;
}
