/*
 * Copyright Fraunhofer Institute for Material Flow and Logistics
 *
 * Licensed under the Apache License, Version 2.0 (the "License").
 * For details on the licensing terms, see the LICENSE file.
 * SPDX-License-Identifier: Apache-2.0
 */

import { DatePipe } from '@angular/common';
import { Component, effect, inject, signal, ViewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginator, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterModule } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query-experimental';
import { ProcessStepActivityDto } from '@h2-trust/contracts/dtos';
import { MeasurementUnit } from '@h2-trust/domain';
import { RfnboChipComponent } from '../../../../layout/chips/rfnbo-chip.component';
import { ErrorCardComponent } from '../../../../layout/error-card/error-card.component';
import { H2TrustRouterLinks } from '../../../../shared/constants/router-links';
import { EnumPipe } from '../../../../shared/pipes/enum.pipe';
import { UnitPipe } from '../../../../shared/pipes/unit.pipe';
import { processStepActivityQueryOptions } from '../../../../shared/queries/batch.query';
import { BatchService } from '../../../../shared/services/batch/batch.service';
import { PaginationModel } from '../../../production/model/pagination.model';

interface ActivityFilter {
  startDate: string | null;
  endDate: string | null;
}

@Component({
  selector: 'app-batch-activity',
  imports: [
    MatTableModule,
    MatPaginatorModule,
    MatFormFieldModule,
    MatInputModule,
    MatDatepickerModule,
    MatSelectModule,
    MatButtonModule,
    MatTooltipModule,
    ReactiveFormsModule,
    DatePipe,
    RouterModule,
    UnitPipe,
    EnumPipe,
    RfnboChipComponent,
    ErrorCardComponent,
  ],
  providers: [provideNativeDateAdapter()],
  templateUrl: './batch-activity.component.html',
})
export class BatchActivityComponent {
  protected readonly MeasurementUnit = MeasurementUnit;
  protected readonly H2TrustRouterLinks = H2TrustRouterLinks;
  private readonly paginationStorageKey = 'h2-trust.pagination.transferred-hydrogen';

  protected readonly pagination = signal<PaginationModel>(this.getStoredPagination());

  protected readonly persistPaginationEffect = effect(() => {
    localStorage.setItem(this.paginationStorageKey, JSON.stringify(this.pagination()));
  });
  private readonly batchService = inject(BatchService);

  protected readonly startDateControl = new FormControl<Date | null>(null);
  protected readonly endDateControl = new FormControl<Date | null>(null);

  protected readonly displayedColumns = ['id', 'amount', 'createdAt', 'processType', 'rfnboType', 'recipient', 'dpp'];

  protected readonly dataSource = new MatTableDataSource<ProcessStepActivityDto>();

  protected readonly activityQuery = injectQuery(() => processStepActivityQueryOptions(this.batchService));

  protected readonly activityEffect = effect(() => {
    this.dataSource.data = this.activityQuery.data() ?? [];
    this.applyFilters();
  });

  constructor() {
    this.dataSource.filterPredicate = (activity: ProcessStepActivityDto, serializedFilter: string): boolean => {
      const filter = JSON.parse(serializedFilter) as ActivityFilter;
      const activityDate = new Date(activity.createdAt);

      const matchesStartDate = !filter.startDate || activityDate >= new Date(filter.startDate);

      const matchesEndDate =
        !filter.endDate || activityDate <= new Date(new Date(filter.endDate).setHours(23, 59, 59, 999));

      return matchesStartDate && matchesEndDate;
    };
    this.startDateControl.valueChanges.subscribe(() => this.applyFilters());
    this.endDateControl.valueChanges.subscribe(() => this.applyFilters());
  }

  @ViewChild(MatPaginator)
  set paginator(paginator: MatPaginator | undefined) {
    if (!paginator) {
      return;
    }

    paginator.pageIndex = this.pagination().pageIndex;
    paginator.pageSize = this.pagination().pageSize;

    this.dataSource.paginator = paginator;

    paginator.page.subscribe((event: PageEvent) => {
      this.pagination.set({
        pageIndex: event.pageIndex,
        pageSize: event.pageSize,
      });
    });

    this.applyFilters();
  }

  protected clearFilters(): void {
    this.startDateControl.reset();
    this.endDateControl.reset();
  }

  private getStoredPagination(): PaginationModel {
    const storedPagination = localStorage.getItem(this.paginationStorageKey);

    if (!storedPagination) {
      return {
        pageIndex: 0,
        pageSize: 5,
      };
    }

    try {
      const parsedPagination = JSON.parse(storedPagination) as Partial<PaginationModel>;

      return {
        pageIndex: parsedPagination.pageIndex ?? 0,
        pageSize: parsedPagination.pageSize ?? 5,
      };
    } catch {
      return {
        pageIndex: 0,
        pageSize: 5,
      };
    }
  }

  private applyFilters(): void {
    const filter: ActivityFilter = {
      startDate: this.startDateControl.value?.toISOString() ?? null,
      endDate: this.endDateControl.value?.toISOString() ?? null,
    };

    this.dataSource.filter = JSON.stringify(filter);
    this.dataSource.paginator?.firstPage();
  }
}
