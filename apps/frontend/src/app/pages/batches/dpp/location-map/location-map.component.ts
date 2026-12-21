/*
 * Copyright Fraunhofer Institute for Material Flow and Logistics
 *
 * Licensed under the Apache License, Version 2.0 (the "License").
 * For details on the licensing terms, see the LICENSE file.
 * SPDX-License-Identifier: Apache-2.0
 */

import { DecimalPipe } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { injectQuery } from '@tanstack/angular-query-experimental';
import * as L from 'leaflet';
import { CompanyDto, UserDto } from '@h2-trust/contracts/dtos';
import { CompanyType } from '@h2-trust/domain';
import { companiesQueryOptions } from '../../../../shared/queries/companies.query';
import { AuthService } from '../../../../shared/services/auth/auth.service';
import { CompaniesService } from '../../../../shared/services/companies/companies.service';
import { haversineDistanceKm } from './geo-distance';

export interface CompanyLocation {
  id: string;
  name: string;
  type: CompanyType;
  users: UserDto[];
  address: string;
  latitude: number;
  longitude: number;
}

interface CurrentUser {
  id: string;
  email: string;
}

export interface LocationDistance {
  from: CompanyLocation;
  to: CompanyLocation;
  distanceKm: number;
}

@Component({
  selector: 'app-location-map',
  imports: [DecimalPipe, MatFormFieldModule, MatSelectModule],
  providers: [CompaniesService],
  templateUrl: './location-map.component.html',
  styleUrl: './location-map.component.scss',
  encapsulation: ViewEncapsulation.None,
})
export class LocationMapComponent {
  producerName = input<string | undefined>(undefined);

  protected readonly companyTypeLabels: Record<CompanyType, string> = {
    [CompanyType.POWER_PRODUCER]: 'Power producer',
    [CompanyType.HYDROGEN_PRODUCER]: 'Hydrogen producer',
    [CompanyType.HYDROGEN_RECIPIENT]: 'Hydrogen recipient',
  };

  protected readonly companyTypeColors: Record<CompanyType, string> = {
    [CompanyType.POWER_PRODUCER]: '#e0a526',
    [CompanyType.HYDROGEN_PRODUCER]: '#1f6a79',
    [CompanyType.HYDROGEN_RECIPIENT]: '#689f8e',
  };

  protected readonly companyTypes = Object.values(CompanyType);

  private readonly companiesService = inject(CompaniesService);
  private readonly authService = inject(AuthService);
  protected readonly companiesQuery = injectQuery(() => companiesQueryOptions(this.companiesService));

  private readonly currentUser = signal<CurrentUser | undefined>(undefined);

  protected readonly locations = computed<CompanyLocation[]>(() =>
    (this.companiesQuery.data() ?? []).flatMap((company) => this.toLocation(company) ?? []),
  );

  protected readonly companiesWithoutLocation = computed<string[]>(() =>
    (this.companiesQuery.data() ?? []).filter((company) => !this.toLocation(company)).map((company) => company.name),
  );

  protected readonly ownLocation = computed<CompanyLocation | undefined>(() => {
    const user = this.currentUser();
    if (!user) {
      return undefined;
    }

    const email = user.email.toLowerCase();
    return (
      this.locations().find((location) => location.users.some((u) => u.id === user.id)) ??
      this.locations().find((location) => !!email && location.users.some((u) => u.email?.toLowerCase() === email))
    );
  });

  protected readonly ownUserName = computed<string | undefined>(() => {
    const user = this.currentUser();
    const users = this.ownLocation()?.users ?? [];
    return (users.find((u) => u.id === user?.id) ?? users.find((u) => u.email === user?.email))?.name;
  });

  protected readonly fromId = linkedSignal<string | undefined>(() => this.ownLocation()?.id ?? this.defaultFrom()?.id);
  protected readonly toId = linkedSignal<string | undefined>(() => this.defaultTo(this.fromId())?.id);

  protected readonly from = computed(() => this.locations().find((location) => location.id === this.fromId()));
  protected readonly to = computed(() => this.locations().find((location) => location.id === this.toId()));

  protected readonly distanceKm = computed<number | undefined>(() => {
    const from = this.from();
    const to = this.to();
    return from && to ? haversineDistanceKm(from, to) : undefined;
  });

  protected readonly distanceList = computed<LocationDistance[]>(() => {
    const locations = this.locations();
    const own = this.ownLocation();
    const distances: LocationDistance[] = [];

    if (own) {
      locations
        .filter((to) => to.id !== own.id)
        .forEach((to) => distances.push({ from: own, to, distanceKm: haversineDistanceKm(own, to) }));
    } else {
      locations.forEach((from, i) =>
        locations.slice(i + 1).forEach((to) => distances.push({ from, to, distanceKm: haversineDistanceKm(from, to) })),
      );
    }

    return distances.sort((a, b) => a.distanceKm - b.distanceKm);
  });

  private readonly mapContainer = viewChild.required<ElementRef<HTMLDivElement>>('map');
  private readonly mapReady = signal(false);
  private map?: L.Map;
  private readonly markerLayer = L.layerGroup();
  private readonly routeLayer = L.layerGroup();
  private hasFittedBounds = false;
  private resizeObserver?: ResizeObserver;

  constructor() {
    afterNextRender(() => this.initMap());
    this.loadCurrentUser();

    effect(() => {
      const locations = this.locations();
      const ownLocation = this.ownLocation();
      if (this.mapReady()) {
        this.renderMarkers(locations, ownLocation);
      }
    });

    effect(() => {
      const from = this.from();
      const to = this.to();
      const distanceKm = this.distanceKm();
      if (this.mapReady()) {
        this.renderRoute(from, to, distanceKm);
      }
    });

    inject(DestroyRef).onDestroy(() => {
      this.resizeObserver?.disconnect();
      this.map?.remove();
    });
  }

  protected selectPair(distance: LocationDistance): void {
    this.fromId.set(distance.from.id);
    this.toId.set(distance.to.id);
  }

  protected isSelectedPair(distance: LocationDistance): boolean {
    const ids = [this.fromId(), this.toId()];
    return ids.includes(distance.from.id) && ids.includes(distance.to.id);
  }

  protected personLabel(location: CompanyLocation | undefined): string {
    if (!location) {
      return '';
    }
    if (location.id === this.ownLocation()?.id && this.ownUserName()) {
      return this.ownUserName() ?? '';
    }
    return location.users.map((user) => user.name).join(', ') || location.name;
  }

  private async loadCurrentUser(): Promise<void> {
    try {
      const [id, details] = await Promise.all([this.authService.getUserId(), this.authService.getCurrentUserDetails()]);
      this.currentUser.set({ id, email: details.email });
    } catch {
      this.currentUser.set(undefined);
    }
  }

  private initMap(): void {
    const container = this.mapContainer().nativeElement;
    this.map = L.map(container, { scrollWheelZoom: false }).setView([51.1657, 10.4515], 5);

    this.resizeObserver = new ResizeObserver(() => this.map?.invalidateSize());
    this.resizeObserver.observe(container);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(this.map);

    this.routeLayer.addTo(this.map);
    this.markerLayer.addTo(this.map);
    this.mapReady.set(true);
  }

  private renderMarkers(locations: CompanyLocation[], ownLocation: CompanyLocation | undefined): void {
    this.markerLayer.clearLayers();

    locations.forEach((location) => {
      const isOwn = location.id === ownLocation?.id;
      const marker = L.circleMarker([location.latitude, location.longitude], {
        radius: isOwn ? 12 : 9,
        color: isOwn ? '#0b3f4b' : '#ffffff',
        weight: isOwn ? 3 : 2,
        fillColor: this.companyTypeColors[location.type],
        fillOpacity: 1,
      })
        .bindTooltip(isOwn ? `${location.name} (you)` : location.name, { direction: 'top', offset: [0, -8] })
        .bindPopup(() => this.createPopupContent(location, isOwn))
        .addTo(this.markerLayer);

      if (isOwn) {
        marker.bringToFront();
      }
    });

    if (locations.length > 0 && !this.hasFittedBounds) {
      this.hasFittedBounds = true;
      this.map?.fitBounds(L.latLngBounds(locations.map((location) => [location.latitude, location.longitude])), {
        padding: [40, 40],
        maxZoom: 10,
      });
    }
  }

  private renderRoute(
    from: CompanyLocation | undefined,
    to: CompanyLocation | undefined,
    distanceKm: number | undefined,
  ): void {
    this.routeLayer.clearLayers();

    if (!from || !to || from.id === to.id || distanceKm === undefined) {
      return;
    }

    L.polyline(
      [
        [from.latitude, from.longitude],
        [to.latitude, to.longitude],
      ],
      { color: '#1f6a79', weight: 3, dashArray: '8 6' },
    )
      .bindTooltip(`${distanceKm.toFixed(1)} km`, { permanent: true, direction: 'center', className: 'font-semibold' })
      .addTo(this.routeLayer);
  }

  private createPopupContent(location: CompanyLocation, isOwn: boolean): HTMLElement {
    const container = document.createElement('div');
    container.className = 'flex flex-col gap-1 text-sm';

    const append = (text: string, className: string) => {
      const element = document.createElement('span');
      element.className = className;
      element.textContent = text;
      container.appendChild(element);
    };

    append(location.name, 'font-semibold text-neutral-800');
    append(
      isOwn ? `${this.companyTypeLabels[location.type]} · your location` : this.companyTypeLabels[location.type],
      'text-xs text-neutral-500',
    );
    if (location.users.length > 0) {
      append(location.users.map((user) => user.name).join(', '), 'text-neutral-700');
    }
    append(location.address, 'text-xs text-neutral-500');

    return container;
  }

  private toLocation(company: CompanyDto): CompanyLocation | undefined {
    const latitude = company.address?.latitude;
    const longitude = company.address?.longitude;

    if (latitude === null || latitude === undefined || longitude === null || longitude === undefined) {
      return undefined;
    }

    const { street, postalCode, city, country } = company.address;

    return {
      id: company.id,
      name: company.name,
      type: company.type,
      users: company.users ?? [],
      address: `${street}, ${postalCode} ${city}, ${country}`,
      latitude: Number(latitude),
      longitude: Number(longitude),
    };
  }

  private defaultFrom(): CompanyLocation | undefined {
    const locations = this.locations();
    return (
      locations.find((location) => location.name === this.producerName()) ??
      locations.find((location) => location.type === CompanyType.HYDROGEN_PRODUCER) ??
      locations[0]
    );
  }

  private defaultTo(fromId: string | undefined): CompanyLocation | undefined {
    const others = this.locations().filter((location) => location.id !== fromId);
    return others.find((location) => location.type === CompanyType.HYDROGEN_RECIPIENT) ?? others[0];
  }
}
