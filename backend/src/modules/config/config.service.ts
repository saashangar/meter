import { Injectable } from '@nestjs/common';
import { Env, Section } from 'atenv';
import { IsOptional } from 'class-validator';
import { requireHost, requirePort } from '../../env';

class S3Settings {
  @Env('S3_ENDPOINT')
  endpoint: string;

  @IsOptional()
  @Env('S3_REGION')
  region: string;

  @Env('S3_BUCKET_ID')
  bucketId: string;

  @Env('S3_ACCESS_KEY')
  accessKey: string;

  @Env('S3_SECRET_KEY')
  secretKey: string;
}

@Injectable()
export class ConfigService {
  readonly port = requirePort('APP_PORT');
  readonly host = requireHost('APP_HOST');

  @Section(() => S3Settings)
  s3: S3Settings;
}
