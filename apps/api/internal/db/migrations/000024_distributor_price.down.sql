ALTER TABLE kitchens ADD COLUMN revenue_share_config jsonb;
ALTER TABLE payouts RENAME COLUMN cost_complete TO deduction_configured;
ALTER TABLE payouts RENAME COLUMN frosmart_margin TO deduction;
ALTER TABLE order_items DROP COLUMN unit_cost;
ALTER TABLE products DROP COLUMN distributor_price;
