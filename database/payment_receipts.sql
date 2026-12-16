CREATE TABLE IF NOT EXISTS payment_receipts (
    request_id INT PRIMARY KEY,
    audit_id INT NOT NULL UNIQUE,
    or_number VARCHAR(100) NOT NULL UNIQUE,
    cashier_id INT NOT NULL,
    cashier_name VARCHAR(150),
    amount_paid DECIMAL(10,2) NOT NULL,
    paid_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
