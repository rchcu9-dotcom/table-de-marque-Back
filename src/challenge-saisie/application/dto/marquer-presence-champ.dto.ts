import { IsBoolean } from 'class-validator';

export class MarquerPresenceChampDto {
  /** true : absent à cet atelier ; false : « Le faire passer ». */
  @IsBoolean()
  absent: boolean;
}
