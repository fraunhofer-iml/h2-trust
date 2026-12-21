/*
 * Copyright Fraunhofer Institute for Material Flow and Logistics
 *
 * Licensed under the Apache License, Version 2.0 (the "License").
 * For details on the licensing terms, see the LICENSE file.
 * SPDX-License-Identifier: Apache-2.0
 */

import { Address, Prisma } from '@prisma/client';
import { auditTimestamp } from './audit-timestamp.constant';

export const AddressSeed: readonly Address[] = Object.freeze([
  {
    id: 'address-power-0',
    createdAt: auditTimestamp,
    updatedAt: auditTimestamp,
    street: 'Joseph-von-Fraunhofer-Str. 2-4',
    postalCode: '44227',
    city: 'Dortmund',
    state: 'Nordrhein-Westfalen',
    country: 'Deutschland',
    latitude: new Prisma.Decimal(51.494028),
    longitude: new Prisma.Decimal(7.407545),
  },
  {
    id: 'address-grid-0',
    createdAt: auditTimestamp,
    updatedAt: auditTimestamp,
    street: 'Porscheplatz 1',
    postalCode: '45127',
    city: 'Essen',
    state: 'Nordrhein-Westfalen',
    country: 'Deutschland',
    latitude: new Prisma.Decimal(51.458168),
    longitude: new Prisma.Decimal(7.015917),
  },
  {
    id: 'address-hydrogen-0',
    createdAt: auditTimestamp,
    updatedAt: auditTimestamp,
    street: 'August-Schmidt-Straße 4',
    postalCode: '44227',
    city: 'Dortmund',
    state: 'Nordrhein-Westfalen',
    country: 'Deutschland',
    latitude: new Prisma.Decimal(51.484383),
    longitude: new Prisma.Decimal(7.413848),
  },
  {
    id: 'address-recipient-0',
    createdAt: auditTimestamp,
    updatedAt: auditTimestamp,
    street: 'Rathausmarkt 1',
    postalCode: '20095',
    city: 'Hamburg',
    state: 'Hamburg',
    country: 'Deutschland',
    latitude: new Prisma.Decimal(53.550329),
    longitude: new Prisma.Decimal(9.992566),
  },
  {
    id: 'address-power-unit-0',
    createdAt: auditTimestamp,
    updatedAt: auditTimestamp,
    street: 'Hinrich-Schmalfeldt-Straße 42',
    postalCode: '27576',
    city: 'Bremerhaven',
    state: 'Bremen',
    country: 'Deutschland',
    latitude: new Prisma.Decimal(53.558316),
    longitude: new Prisma.Decimal(8.592311),
  },
  {
    id: 'address-hydrogen-unit-0',
    createdAt: auditTimestamp,
    updatedAt: auditTimestamp,
    street: 'Sunderweg 130',
    postalCode: '44147',
    city: 'Dortmund',
    state: 'Nordrhein-Westfalen',
    country: 'Deutschland',
    latitude: new Prisma.Decimal(51.525869),
    longitude: new Prisma.Decimal(7.442557),
  },
]);
