import { AdminActivityLog } from '../admin/admin-activity-log.entity';
import { Banner } from '../banners/entities/banner.entity';
import { CartItem } from '../cart/entities/cart-item.entity';
import { Cart } from '../cart/entities/cart.entity';
import { CustomerAddress } from '../customer-address/entities/customer-address.entity';
import { Category } from '../categories/entities/category.entity';
import { ChatbotNode } from '../chatbot/entities/chatbot-node.entity';
import { ChatbotOption } from '../chatbot/entities/chatbot-option.entity';
import { CustomerServiceEntity } from '../customer-service/customer-service.entity';
import { Feedback } from '../feedback/feedback.entity';
import { ProductVariantInventory } from '../inventory/entities/product-variant-inventory.entity';
import { InventoryBatch } from '../inventory-batch/inventory-batch.entity';
import { InventoryDailySnapshot } from '../inventory-daily-snapshot/inventory-daily-snapshot.entity';
import { InventoryIssueItem } from '../inventory-issues/entities/inventory-issue-item.entity';
import { InventoryIssue } from '../inventory-issues/entities/inventory-issue.entity';
import { InventoryReceiptItem } from '../inventory-receipt/entities/inventory-receipt-item.entity';
import { InventoryReceipt } from '../inventory-receipt/entities/inventory-receipt.entity';
import { InventoryTransaction } from '../inventory-transactions/entities/inventory-transaction.entity';
import { InventoryTransferItem } from '../inventory-transfer/entities/inventory-transfer-item.entity';
import { InventoryTransfer } from '../inventory-transfer/entities/inventory-transfer.entity';
import { OrderItem } from '../orders/entities/order-item.entity';
import { Order } from '../orders/entities/order.entity';
import { Participant } from '../participants/participant.entity';
import { Permission } from '../permission/entities/permission.entity';
import { Policy } from '../policy/policy.entity';
import { PaymentPolicy } from '../policyservice/entities/payment-policy.entity';
import { Prize } from '../prizes/prize.entity';
import { Image } from '../images/image.entity';
import { ProductVariant } from '../product-variant/entities/product-variant.entity';
import { ProductVariantPrice } from '../product-variant-price/entities/product-variant-price.entity';
import { Attribute } from '../products/entities/attribute.entity';
import { CategoryAttribute } from '../products/entities/category-attribute.entity';
import { AttributeOption } from '../products/entities/attribute-option.entity';
import { ProductDetailAttributeValue } from '../product-details/entities/product-detail-attribute-value.entity';
import { ProductUnit } from '../product-units/product-unit.entity';
import { Product } from '../products/entities/product.entity';
import { PromotionApplicability } from '../promotions/entities/promotion-applicability.entity';
import { PromotionBanner } from '../promotions/entities/promotion-banner.entity';
import { Promotion } from '../promotions/entities/promotion.entity';
import { Role } from '../role/entities/role.entity';
import { Setting } from '../settings/entities/setting-email.entity';
import { Supplier } from '../supplier/supplier.entity';
import { PageView } from '../tracking/entities/page-view.entity';
import { Address } from '../users/entities/address.entity';
import { UserPermission } from '../users/entities/user-permission.entity';
import { User } from '../users/entities/user.entity';
import { UserProfileBusiness } from '../users/entities/user_profile_business.entity';
import { UserProfileIndividual } from '../users/entities/user_profile_individual.entity';
import { Warehouse } from '../warehouse/warehouse.entity';
import { InventoryPlatformLink } from '../inventory-platform/entities/inventory-platform-link.entity';
import { InventoryPlatformOp } from '../inventory-platform/entities/inventory-platform-op.entity';
import { InventoryPlatformOrderAllocation } from '../inventory-platform/entities/inventory-platform-order-allocation.entity';

export const DATABASE_ENTITIES = [
  AdminActivityLog,
  Banner,
  CartItem,
  Cart,
  Category,
  ChatbotNode,
  ChatbotOption,
  CustomerServiceEntity,
  Feedback,
  ProductVariantInventory,
  InventoryBatch,
  InventoryDailySnapshot,
  InventoryIssueItem,
  InventoryIssue,
  InventoryReceiptItem,
  InventoryReceipt,
  InventoryTransaction,
  InventoryTransferItem,
  InventoryTransfer,
  OrderItem,
  Order,
  Participant,
  Permission,
  Policy,
  PaymentPolicy,
  Prize,
  Image,
  ProductVariant,
  ProductVariantPrice,
  Attribute,
  CategoryAttribute,
  AttributeOption,
  ProductDetailAttributeValue,
  ProductUnit,
  Product,
  PromotionApplicability,
  PromotionBanner,
  Promotion,
  Role,
  Setting,
  Supplier,
  PageView,
  Address,
  CustomerAddress,
  UserPermission,
  User,
  UserProfileBusiness,
  UserProfileIndividual,
  Warehouse,
  InventoryPlatformLink,
  InventoryPlatformOp,
  InventoryPlatformOrderAllocation,
];
