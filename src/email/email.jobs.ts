/** Dữ liệu các job trong emailQueue (job.name → job.data). */
export interface VerifyEmailJobData {
  email: string;
  token: string;
}

export interface OrderSuccessNotifyJobData {
  orderId?: number | string;
  total: number | string;
  userEmail: string;
}

export interface YepInvitationJobData {
  email: string;
  fullName: string;
  qrCode: string;
}

export type EmailJobData = VerifyEmailJobData | OrderSuccessNotifyJobData | YepInvitationJobData;

/** Đơn hàng truyền vào addOrderSuccessNotifyJob (orderId hoặc id). */
export interface OrderNotifySource {
  orderId?: number | string;
  id?: number | string;
  totalAmount: number | string;
  user: { email: string };
}
